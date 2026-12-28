// Signs in to the live site like a person, goes through the brief's workflow in a new portfolio, compares every total,
// and deletes that portfolio again. Nothing in the organisation's own portfolio is changed.
//
//   node scripts/check-live.mjs [address] [file with the password]
//
// Reads the password of the shared logins from .env.live.local and never prints it. If AI is on, it asks one question,
// for a small part of a cent. The supplied files must be in dataset/ for the import checks.
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import { extractText, getDocumentProxy } from "unpdf";

// So that it works from any folder.
process.chdir(fileURLToPath(new URL("..", import.meta.url)));

const [site = "https://transaction-monitoring.olawoyindaniel15.workers.dev", settings = ".env.live.local"] =
    process.argv.slice(2),
  README = "dataset/README.txt",
  MAILBOX = "dataset/transaction_alerts.mbox",
  TABLE = "dataset/transaction_alerts_raw.csv",
  password = /^(?:SETUP|DEMO)_PASSWORD=(.+)$/m
    .exec(readFileSync(settings, "utf8"))?.[1]
    .trim()
    .replace(/^"(.*)"$/, "$1");
if (!password) throw new Error(`No SETUP_PASSWORD in ${settings}.`);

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
const menu = (page) => page.getByRole("navigation", { name: "Main", exact: true });
/** Waits until one of the headline figures of a dashboard says this. */
const figure = (page, label, value, timeout) =>
  seen(
    page
      .locator("main dl > div")
      .filter({ has: page.getByRole("link", { name: label, exact: true }) })
      .locator("dd")
      .filter({ hasText: new RegExp(`^${value}$`) }),
    timeout,
  );
const headline = (page, name, timeout) => seen(page.getByRole("heading", { level: 1, name }), timeout);
const openCompany = async (page, name) => {
  await page.goto(site);
  await menu(page)
    .getByRole("link", { name: new RegExp(`^${name} `) })
    .click();
  await headline(page, name);
  return new URL(page.url()).pathname;
};

/** Presses a button that saves a file, and gives back what is in it. */
async function saved(page, button) {
  const [file] = await Promise.all([
    page.waitForEvent("download", { timeout: 60_000 }),
    page.getByRole("link", { name: button, exact: true }).click(),
  ]);
  return new Uint8Array(await readFile(await file.path()));
}
const wordsOf = async (pdf) =>
  (await extractText(await getDocumentProxy(pdf), { mergePages: true })).text.replace(/\s+/g, " ");
const partsOf = (workbook) =>
  Object.fromEntries(Object.entries(unzipSync(workbook)).map(([name, bytes]) => [name, strFromU8(bytes)]));

async function signedIn(who) {
  const page = await (await browser.newContext()).newPage();
  page.setDefaultTimeout(30_000);
  page.on("pageerror", (e) => console.log(`  The page reported: ${e.message.slice(0, 200)}`));
  const ok = await check(`${who} can sign in`, async () => {
    await page.goto(`${site}/login`);
    await page.getByLabel("Email").fill(`${who}@bas-finance.example`);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await seen(menu(page));
  });
  return ok ? page : null;
}

await check("Nothing is shown to someone who is not signed in", async () => {
  const page = await (await browser.newContext()).newPage();
  await page.goto(`${site}/transactions`);
  is(new URL(page.url()).pathname, "/login");
  for (const path of ["/transactions/export", "/transactions/excel", "/report/pdf"])
    is((await page.request.get(site + path)).status(), 401);
  // Only the app's own clock may set off the reading of mailboxes, and only a lead may look into one.
  is((await page.request.post(`${site}/api/mailbox/scheduled`)).status(), 404);
  is((await page.request.post(`${site}/api/mailbox/look`, { headers: { origin: site }, data: {} })).status(), 401);
});

let horizon;
const lead = await signedIn("lead");
if (lead) {
  await check("The portfolio: ₦17,535,000, 182 transactions, all 137 bank balances match", async () => {
    await lead.goto(site);
    await figure(lead, "Estimated balance", "₦17,535,000");
    await figure(lead, "Transaction volume", "182");
    await seen(lead.getByText("Matches all 137 bank-reported balances"));
  });
  await check("Alpha Commodities: ₦2,655,000, all 48 match", async () => {
    await openCompany(lead, "Alpha Commodities");
    await figure(lead, "Estimated balance", "₦2,655,000");
    await seen(lead.getByText("Matches all 48 bank-reported balances"));
  });
  await check("Horizon Trading: ₦14,880,000, all 89 match", async () => {
    horizon = await openCompany(lead, "Horizon Trading");
    await figure(lead, "Estimated balance", "₦14,880,000");
    await seen(lead.getByText("Matches all 89 bank-reported balances"));
  });
  for (const path of [
    "/companies",
    "/transactions",
    "/alerts",
    "/insights",
    "/report",
    "/import",
    "/held",
    "/settings",
  ])
    await check(`${path} answers`, async () => is((await lead.request.get(site + path)).status(), 200));

  await check("The report on the portfolio is saved as a PDF with the right totals", async () => {
    await lead.goto(`${site}/report`);
    const words = await wordsOf(await saved(lead, "Download PDF"));
    for (const part of ["Executive summary", "₦238,600,000", "₦244,065,000", "₦17,535,000"])
      is(words.includes(part) ? part : "not there", part);
    console.log(`  Its words were written by ${/Written by AI/.test(words) ? "AI" : "fixed rules"}.`);
  });
  await check("The transactions are saved as an Excel workbook with all 182 rows and the right totals", async () => {
    await lead.goto(`${site}/transactions`);
    const parts = partsOf(await saved(lead, "Export to Excel")),
      list = parts["xl/worksheets/sheet2.xml"];
    is(new Set(list.match(/\/transactions\/[0-9a-f-]{36}/g)).size, 182);
    for (const total of ["238600000", "244065000"]) is(list.includes(`<v>${total}</v>`), true);
  });

  const name = `Live check ${new Date().toISOString().slice(5, 16).replace("T", " ")}`;
  const made = await check("A new portfolio starts empty", async () => {
    await lead.goto(site);
    await menu(lead)
      .getByRole("button", { name: /^Portfolio / })
      .click();
    await lead.getByRole("menuitem", { name: "New portfolio" }).click();
    await lead.getByLabel("Name of the portfolio").fill(name);
    await lead.getByRole("button", { name: "Create it" }).click();
    await seen(lead.getByRole("heading", { name: `${name} is ready for its first company` }));
  });
  if (made) {
    if (![README, MAILBOX, TABLE].every((f) => existsSync(f))) console.log("– The files from the brief are not here.");
    else {
      await check("The 200 emails: it asks whose accounts they are, then has the same totals", async () => {
        await lead.goto(`${site}/import`);
        await lead.getByLabel("Choose files to import").setInputFiles([README, MAILBOX]);
        await headline(lead, "Set up the accounts in these notifications", 60_000);
        await lead.getByRole("button", { name: "Add these 2 accounts and read the notifications" }).click();
        await figure(lead, "Estimated balance", "₦17,535,000", 60_000);
        await figure(lead, "Transaction volume", "182");
        await figure(lead, "Outstanding risk alerts", "43");
      });
      await check("The other file of the same emails adds nothing", async () => {
        await lead.goto(`${site}/import`);
        await lead.getByLabel("Choose files to import").setInputFiles(TABLE);
        await headline(lead, "Nothing new: every email was already here", 60_000);
      });
      await check("A pasted notification moves Alpha to ₦1,655,000", async () => {
        await lead.goto(`${site}/import`);
        await lead.getByRole("tab", { name: "Paste a notification" }).click();
        await lead
          .getByLabel("The notification")
          .fill(
            "Account: ******1234\nTransaction Type: DEBIT\nAmount: NGN 1,000,000.00\nTransaction Date: 02-Jan-2027 10:00 WAT\nNarration: Transfer to Fuel supplier\nReference: TXN500",
          );
        await lead.getByLabel("Bank", { exact: true }).selectOption("Bank A");
        await lead.getByRole("button", { name: "Read it" }).click();
        await lead.waitForURL(/\/transactions\//);
        await openCompany(lead, "Alpha Commodities");
        await figure(lead, "Estimated balance", "₦1,655,000");
      });
      await check("The chat answers from the records", async () => {
        await lead.getByRole("button", { name: "Ask AI", exact: true }).click();
        const chat = lead.getByRole("dialog", { name: "Ask about your records" });
        await chat.getByLabel("Your question").fill("How much came into Horizon in total?");
        await chat.getByRole("button", { name: "Send" }).click();
        await seen(chat.getByText("164,300,000"), 60_000);
      });
    }
    await check("A mailbox: Google's own server answers, and turns down a made-up password", async () => {
      await lead.goto(`${site}/import/mailbox`);
      await lead.getByLabel("Address of the mailbox").fill(`nobody-${Date.now()}@example.com`);
      await lead.getByRole("radio", { name: "Gmail or Google Workspace" }).check();
      await lead.getByLabel("App password", { exact: true }).fill("not a real password");
      await lead.getByRole("button", { name: "Look inside" }).click();
      await seen(lead.getByText("imap.gmail.com did not accept this address and password"), 45_000);
    });
    await check("The new portfolio can be deleted again", async () => {
      await lead.goto(`${site}/settings?part=portfolio`);
      // Never the organisation's own, which has no such button.
      await seen(menu(lead).getByRole("button", { name: `Portfolio ${name}` }));
      await lead.getByRole("button", { name: "Delete this portfolio" }).click();
      await lead.getByRole("button", { name: "Yes, delete it" }).click();
      await figure(lead, "Estimated balance", "₦17,535,000");
      is(await lead.getByText(name).count(), 0);
    });
  }
}

const alpha = await signedIn("alpha");
if (alpha && horizon)
  await check("Someone limited to Alpha cannot reach Horizon", async () => {
    is((await alpha.request.get(site + horizon)).status(), 404);
    for (const path of ["/", "/transactions", "/alerts?show=all", "/insights", "/report", "/transactions/export"])
      is(/Horizon|HB0\d\d/.test(await (await alpha.request.get(site + path)).text()), false);
    is(
      /Horizon|HB0\d\d/.test(
        await wordsOf(await (await alpha.request.get(`${site}/report/pdf`)).body().then((b) => new Uint8Array(b))),
      ),
      false,
    );
    const mine = partsOf(new Uint8Array(await (await alpha.request.get(`${site}/transactions/excel`)).body()));
    is(/Horizon|HB0\d\d/.test(Object.values(mine).join("")), false);
    is((await alpha.request.get(`${site}/report/pdf?company=${horizon.split("/").at(-1)}`)).status(), 404);
    await alpha.goto(`${site}/import`);
    is(new URL(alpha.url()).pathname === "/import", false);
  });

await browser.close();
console.log(bad ? `\n${bad} of ${good + bad} checks failed.` : `\nAll ${good} checks passed.`);
process.exit(bad ? 1 : 0);
