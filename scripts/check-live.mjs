// Signs in to the live site like a person, goes through the brief's workflow there, and leaves it as it was.
//
//   node scripts/check-live.mjs
//
// Reads the demo password from .env.live.local and never prints it. Imports go into the practice workspace, only when
// that is empty, and it is emptied again at the end. If AI is on, it asks one question, for a small part of a cent.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

// So that it works from any folder.
process.chdir(fileURLToPath(new URL("..", import.meta.url)));

const [
    site = "https://transaction-monitoring.olawoyindaniel15.workers.dev",
    settings = ".env.live.local",
    mailbox = "dataset/transaction_alerts.mbox",
    table = "dataset/transaction_alerts_raw.csv",
  ] = process.argv.slice(2),
  password = /^DEMO_PASSWORD=(.+)$/m
    .exec(readFileSync(settings, "utf8"))?.[1]
    .trim()
    .replace(/^"(.*)"$/, "$1");
if (!password) throw new Error(`No DEMO_PASSWORD in ${settings}.`);

/** Playwright's own browser, or else the one this computer has. */
async function start() {
  const { E2E_BROWSER: named } = process.env;
  for (const options of [named ? { executablePath: named } : {}, { channel: "chrome" }, { channel: "msedge" }])
    try {
      return await chromium.launch(options);
    } catch {
      // Not on this computer. Try the next one.
    }
  throw new Error("No browser found. Run `pnpm exec playwright install chromium` first.");
}
const browser = await start();
let good = 0,
  bad = 0;
/** Runs one check, and says how it went and how long it took. */
async function check(what, run) {
  const start = Date.now(),
    time = () => `${((Date.now() - start) / 1000).toFixed(1)}s`;
  try {
    await run();
    good++;
    console.log(`✓ ${what} (${time()})`);
    return true;
  } catch (e) {
    bad++;
    console.log(`✗ ${what} (${time()}): ${String(e?.message ?? e).split("\n")[0]}`);
    return false;
  }
}
const is = (got, want) => {
  if (got !== want) throw new Error(`expected ${want}, got ${got}`);
};
const seen = (locator, timeout = 30_000) => locator.first().waitFor({ timeout });

async function signedIn(who) {
  const page = await (await browser.newContext()).newPage();
  page.setDefaultTimeout(30_000);
  page.on("pageerror", (e) => console.log(`  The page reported: ${e.message.slice(0, 200)}`));
  const ok = await check(`${who} can sign in`, async () => {
    await page.goto(`${site}/login`);
    await page.getByLabel("Email").fill(`${who}@bas-finance.example`);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await seen(page.getByRole("link", { name: "Waterline, overview" }));
  });
  return ok ? page : null;
}
const company = async (page, name) =>
  await page.getByRole("link", { name: `Open ${name}` }).getAttribute("href", { timeout: 30_000 });
const cash = async (page, name, amount, agreed) => {
  await page.goto(site);
  await page.goto(site + (await company(page, name)));
  is(await page.locator(".fig").first().innerText(), amount);
  if (agreed) await seen(page.getByText(agreed));
};
const bringIn = async (page, file, heading) => {
  await page.goto(`${site}/import`);
  await page.getByLabel("Choose email files to import").setInputFiles(file);
  await seen(page.getByRole("heading", { name: heading }), 60_000);
};

let horizon;
const lead = await signedIn("lead");
if (lead) {
  await check("The portfolio holds ₦17,535,000", async () => {
    await lead.goto(site);
    is(await lead.locator(".fig").first().innerText(), "₦17,535,000");
    horizon = await company(lead, "Horizon");
  });
  await check("Alpha holds ₦2,655,000, and 48 of 48 bank balances agree", () =>
    cash(lead, "Alpha", "₦2,655,000", "48 of 48"),
  );
  await check("Horizon holds ₦14,880,000, and 89 of 89 agree", () => cash(lead, "Horizon", "₦14,880,000", "89 of 89"));
  await check("The export has 182 transactions", async () => {
    const text = await (await lead.request.get(`${site}/transactions/export`)).text();
    is(text.trim().split("\n").length - 1, 182);
  });
  for (const path of ["/transactions", "/alerts", "/import", "/held", "/ask", "/report", "/settings"])
    await check(`${path} answers`, async () => is((await lead.request.get(site + path)).status(), 200));
}

const alpha = await signedIn("alpha");
if (alpha && horizon)
  await check("Someone limited to Alpha cannot open Horizon", async () => {
    is((await alpha.request.get(site + horizon)).status(), 404);
    for (const path of ["/", "/transactions", "/alerts?show=all", "/report", "/transactions/export"])
      is(/Horizon|HB0\d\d/.test(await (await alpha.request.get(site + path)).text()), false);
  });

const practice = await signedIn("practice");
if (practice) {
  await practice.goto(site);
  if (!(await practice.getByRole("heading", { name: "Nothing imported yet" }).count()))
    console.log("– The practice workspace is in use, so importing was not tried. Clear it in Settings first.");
  else if (!existsSync(mailbox) || !existsSync(table)) console.log("– The files from the brief are not here.");
  else {
    await check("The 200 emails give 182 transactions", () =>
      bringIn(practice, mailbox, "182 new transactions from 200 emails"),
    );
    await check("The other file adds nothing", () =>
      bringIn(practice, table, "Nothing new: every email was already here"),
    );
    await check("The 12 test emails add 4, and Alpha then holds ₦955,000", async () => {
      const sample = await practice.request.get(`${site}/import/sample`);
      await bringIn(
        practice,
        { name: "test-emails.mbox", mimeType: "application/mbox", buffer: await sample.body() },
        "4 new transactions from 12 emails",
      );
      await cash(practice, "Alpha", "₦955,000");
    });
    await practice.goto(`${site}/ask`);
    if (await practice.getByText("AI is not switched on here").count())
      console.log("– AI is not switched on yet, so no question was asked.");
    else
      await check("AI answers a question with the right figure", async () => {
        const question = "How much money came into Alpha in total, from 21 to 31 December 2026?";
        await practice.goto(`${site}/ask?q=${encodeURIComponent(question)}`);
        await seen(practice.getByRole("main").getByText("74,300,000"), 90_000);
      });
    await check("The practice workspace is empty again", async () => {
      await practice.goto(`${site}/settings`);
      await practice.getByRole("button", { name: "Clear it and start again" }).click();
      await seen(practice.getByText("The practice workspace is empty again."));
      await practice.goto(site);
      await seen(practice.getByRole("heading", { name: "Nothing imported yet" }));
    });
  }
}
await browser.close();
console.log(bad ? `\n${bad} of ${good + bad} checks failed.` : `\nAll ${good} checks passed.`);
process.exit(bad ? 1 : 0);
