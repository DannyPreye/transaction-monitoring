import { expect, test, type Page } from "@playwright/test";
import { sampleMailbox } from "../tests/made-up/emails";
import {
  as,
  cash,
  chatOf,
  complaints,
  figure,
  file,
  haveFiles,
  MAILBOX,
  menu,
  newPortfolio,
  README,
  TABLE,
  type Upload,
} from "./helpers";

/** The way through the app that the brief asks for, by somebody who starts with an empty portfolio. */
test.skip(!haveFiles, "The files from the brief are not here.");
test.describe.configure({ mode: "serial" });

const ALPHA = "Alpha Commodities",
  HORIZON = "Horizon Trading";
let page: Page, said: string[];
test.beforeAll(async ({ browser }) => {
  page = await as(browser, "lead");
  said = complaints(page);
});
test.afterAll(() => expect(said).toEqual([]));

const bringIn = async (...what: Upload[]) => {
  await page.goto("/import");
  await page.getByLabel("Choose files to import").setInputFiles(what);
};
const became = (title: string) =>
  expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
const waiting = (reference: string) =>
  page.getByRole("listitem").filter({ hasText: reference }).getByRole("link").first();

test("the 200 emails, loaded into an empty portfolio, give 182 transactions and both closing balances", async () => {
  await newPortfolio(page, "The supplied emails");
  await bringIn(file(README), file(MAILBOX));
  await became("Set up the accounts in these notifications");
  // The list that came with the emails fills the form in. The two accounts that are not on it stay out.
  for (const [n, values] of [
    [ALPHA, "8,000,000", "2026-12-21", "2,000,000", "5,000,000"],
    [HORIZON, "15,000,000", "2026-12-21", "5,000,000", "10,000,000"],
  ].entries())
    for (const [i, label] of [
      "Portfolio company",
      "Opening balance",
      "At the start of",
      "Minimum liquidity threshold",
      "Large outgoing transfer threshold",
    ].entries())
      await expect(page.getByLabel(label).nth(n)).toHaveValue(values[i]);
  await page.getByRole("button", { name: "Add these 2 accounts and read the notifications" }).click();

  await expect(figure(page, "Estimated balance")).toHaveText("₦17,535,000", { timeout: 30_000 });
  for (const [label, value] of [
    ["Total inflows", "₦238,600,000"],
    ["Total outflows", "₦244,065,000"],
    ["Net cash flow", "−₦5,465,000"],
    ["Transaction volume", "182"],
    ["Outstanding risk alerts", "43"],
  ])
    await expect(figure(page, label)).toHaveText(value);
  await expect(page.getByText("Matches all 137 bank-reported balances")).toBeVisible();
  await cash(page, ALPHA, "₦2,655,000");
  await expect(page.getByText("Matches all 48 bank-reported balances")).toBeVisible();
  await cash(page, HORIZON, "₦14,880,000");
  await expect(page.getByText("Matches all 89 bank-reported balances")).toBeVisible();
});

test("the import says what became of every email", async () => {
  await page.goto("/import");
  await page.locator("main a.cover[href^='/import/']").first().click();
  await became("182 new transactions from 200 emails");
  for (const [n, what] of [
    [182, "Transactions recorded"],
    [4, "Need review"],
    [1, "Failed payment"],
    [6, "Duplicate notifications"],
    [5, "Exact copies of an email"],
    [2, "Not about a payment"],
  ])
    await expect(page.getByRole("link", { name: new RegExp(`^${n}\\s*${what}$`) })).toBeVisible();
  await page.getByRole("link", { name: "Open the dashboard" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Portfolio dashboard" })).toBeVisible();
});

test("importing again, from either file, changes nothing", async () => {
  await bringIn(file(TABLE));
  await became("Nothing new: every email was already here");
  await bringIn(file(MAILBOX));
  await became("Nothing new: every email was already here");
  await page.goto("/");
  await expect(figure(page, "Estimated balance")).toHaveText("₦17,535,000");
  await expect(figure(page, "Transaction volume")).toHaveText("182");
});

test("the register narrows down, and a transaction leads to its notification", async () => {
  await page.goto("/transactions");
  await page.getByLabel("Reference, name, words or amount").fill("TXN026");
  await expect(page).toHaveURL(/q=TXN026/);
  const rows = page.getByRole("main").getByRole("row");
  await expect(rows).toHaveCount(2);
  await rows.nth(1).getByRole("link").first().click();
  await expect(page).toHaveURL(/\/transactions\/[0-9a-f-]{36}/);
  await expect(page.getByText("₦395,000").first()).toBeVisible();
  await expect(page.locator(".paper mark").filter({ hasText: "TXN026" }).first()).toBeVisible();

  await page.goto("/transactions?from=2026-12-24&to=2026-12-24&type=debit");
  await expect(rows.nth(1)).toBeVisible();
  for (const text of (await rows.allInnerTexts()).slice(1)) expect(text).toMatch(/24 Dec[\s\S]*−₦/);

  await page.goto("/transactions");
  await page.getByRole("combobox", { name: "Company", exact: true }).selectOption({ label: HORIZON });
  await expect(page).toHaveURL(/company=/);
  await expect(page.getByText("91 of 182 transactions")).toBeVisible();

  // A category gathers payments that the bank worded differently. Asking for credits puts it away again.
  await page.goto("/transactions");
  await page.getByLabel("Category").selectOption({ label: "Fuel" });
  await expect(page).toHaveURL(/category=fuel/);
  await expect(rows.filter({ hasText: "Diesel purchase" }).first()).toBeVisible();
  await expect(page.getByRole("main").getByText("₦9,770,000")).toHaveCount(2);
  await page.getByRole("radio", { name: "Credit" }).click();
  await expect(page).toHaveURL(/type=credit$/);
  await rows
    .nth(1)
    .getByRole("link", { name: /^Original notification/ })
    .click();
  await expect(page).toHaveURL(/#email$/);
  await expect(page.locator("#email")).toBeInViewport();
});

test("an alert says what triggered it, and can be looked into and resolved", async () => {
  await page.goto("/alerts");
  await page.getByRole("link", { name: /TXNFAILED did not go through/ }).click();
  await became("A ₦7,500,000 payment failed");
  await expect(page.getByText("The company had about ₦1,705,000").first()).toBeVisible();
  await page.getByRole("radio", { name: "Under review" }).click();
  await expect(page.getByText("Alert marked as under review.")).toBeVisible();
  // Over a slow connection, what is typed during a save is something new, and must not be cleared with it.
  await page.route("**/alerts/**", async (route) => {
    if (route.request().method() === "POST") await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await page.getByLabel("What did you find?").fill("Called the company. The supplier was paid the next day.");
  await page.getByRole("button", { name: "Save observation" }).click();
  await page.getByLabel("What did you find?").fill("They will send");
  await expect(page.getByRole("listitem").filter({ hasText: "Called the company." })).toBeVisible();
  await expect(page.getByLabel("What did you find?")).toHaveValue("They will send");
  await page.unroute("**/alerts/**");
  await page.getByRole("radio", { name: "Action" }).click();
  await page.getByLabel("What needs doing?").fill("Ask for the supplier’s receipt.");
  await page.getByRole("button", { name: "Record action" }).click();
  await expect(page.getByRole("checkbox", { name: "Done: Ask for the supplier’s receipt." })).toBeVisible();
  await expect(page.getByLabel("What needs doing?")).toHaveValue("");

  await page.getByRole("radio", { name: "Resolved" }).click();
  await page.locator("textarea[name=note]").fill("Settled with the supplier.");
  await page.getByRole("button", { name: "Mark as resolved" }).click();
  await expect(page.getByText("Alert resolved.")).toBeVisible();
  await expect(page.getByRole("radio", { name: "Resolved" })).toHaveAttribute("aria-checked", "true");
  await page.goto("/alerts?show=resolved");
  await expect(page.getByRole("link", { name: /TXNFAILED did not go through/ })).toBeVisible();
  await page.goto("/alerts");
  await expect(page.getByRole("heading", { name: "Risk alerts" })).toBeVisible();
  await expect(page.getByRole("link", { name: /TXNFAILED did not go through/ })).toHaveCount(0);
});

test("AI explains a company, and what does not match the records is taken out", async () => {
  await cash(page, ALPHA, "₦2,655,000");
  await expect(page.getByText("Written by fixed rules")).toBeVisible();
  await page.getByRole("link", { name: "Have AI write it" }).click();
  await expect(page.getByText("Written by AI")).toBeVisible({ timeout: 30_000 });
  const main = page.getByRole("main");
  for (const part of ["Unusual activity", "Emerging risks", "Cash flow trends", "Recommendations"])
    await expect(main.getByRole("heading", { name: part })).toBeVisible();
  await expect(main.getByRole("link", { name: "TXN026" }).first()).toBeVisible();
  await expect(main.getByText("1 statement did not match, so it was taken out.")).toBeVisible();
  await expect(main.getByRole("heading", { name: "A planted mistake" })).toHaveCount(0);

  await main.getByRole("button", { name: "Record as an action" }).first().click();
  await expect(main.getByRole("button", { name: "Recorded as an action" })).toBeVisible();
  await cash(page, ALPHA, "₦2,655,000");
  await expect(page.getByRole("checkbox", { name: /Call Alpha about the refused payment/ })).toBeVisible();
});

test("a question is answered in the chat with its transactions, and a made-up amount is taken out", async () => {
  await page.getByRole("button", { name: "Ask AI", exact: true }).click();
  const chat = chatOf(page);
  await chat.getByLabel("Your question").fill("Why did Alpha fall below its minimum on 26 December?");
  await chat.getByRole("button", { name: "Send" }).click();
  await expect(chat.getByText("1 statement did not match what was looked up")).toBeVisible({ timeout: 30_000 });
  await expect(chat.getByRole("link", { name: "TXN026" })).toBeVisible();
  await expect(chat.getByText("987,654")).toHaveCount(0);
  // Loading the page again shows the saved answer and does not ask, or pay, again.
  await page.goto("/insights");
  await expect(page.getByRole("heading", { name: "Questions you asked before" })).toBeVisible();
  await expect(page.locator("summary").filter({ hasText: "Why did Alpha fall below" })).toHaveCount(1);
});

test("an unclear notification can be set aside with a reason, and that can be undone", async () => {
  await page.goto("/held");
  const unclear = page
    .getByRole("link", { name: "Amount missing or not readable" })
    .or(page.getByRole("link", { name: "Missing details" }));
  await expect(unclear).toHaveCount(2);
  await unclear.first().click();
  await expect(page).toHaveURL(/\/emails\//);
  await page.getByRole("radio", { name: "Set it aside" }).click();
  await page.getByLabel("How do you know?").fill("The bank statement shows no such payment.");
  await page.getByRole("button", { name: "Set it aside" }).click();
  // Back to the list, ready for the next one.
  await expect(page).toHaveURL(/\/held$/);
  await expect(unclear).toHaveCount(1);
  await expect(page.getByText("“The bank statement shows no such payment.”")).toBeVisible();
  await page
    .getByRole("link", { name: /^Set aside:/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Undo this decision" }).click();
  await expect(page.getByRole("radio", { name: "Set it aside" })).toBeVisible();
  await page.goto("/held");
  await expect(unclear).toHaveCount(2);
});

test("adding an unknown account reads its waiting notification again", async () => {
  await page.goto("/held");
  await waiting("TXNUNKNOWN").click();
  await page.getByLabel("Portfolio company").selectOption({ label: "A new company" });
  await page.getByLabel("Company name").fill("Gamma Foods");
  await page.getByLabel("Opening balance").fill("1,000,000");
  await page.getByLabel("Minimum liquidity threshold").fill("600,000");
  await page.getByLabel("Large outgoing transfer threshold").fill("400,000");
  await page.getByRole("button", { name: "Add the account" }).click();
  await became("Recorded");
  await cash(page, "Gamma Foods", "₦550,000");
  await expect(page.getByText("Gamma Foods is ₦50,000 below its minimum").first()).toBeVisible();
  await page.goto("/");
  await expect(figure(page, "Estimated balance")).toHaveText("₦18,085,000");
  // Taking the company out again leaves the others as they were.
  await menu(page)
    .getByRole("link", { name: /^Gamma Foods / })
    .click();
  await page.getByRole("link", { name: "Edit", exact: true }).click();
  await page.getByRole("button", { name: "Remove this company" }).click();
  await page.getByRole("button", { name: "Yes, remove it" }).click();
  await became("Companies");
  await page.goto("/");
  await expect(figure(page, "Estimated balance")).toHaveText("₦17,535,000");
});

const more: Upload = {
  name: "more-emails.mbox",
  mimeType: "application/mbox",
  buffer: Buffer.from(sampleMailbox()),
};
test("later emails move the figures: new, late, repeated, contradicting and unknown ones", async () => {
  await bringIn(more);
  await became("4 new transactions from 12 emails");
  await cash(page, ALPHA, "₦955,000");
  await cash(page, HORIZON, "₦10,080,000");
  await bringIn(more);
  await became("Nothing new: every email was already here");
  await cash(page, ALPHA, "₦955,000");
});

const useIt = async (why: string) => {
  await page.getByRole("radio", { name: "Use this one" }).click();
  await page.getByLabel("How do you know?").fill(why);
  await page.getByRole("button", { name: "Use this one instead" }).click();
  // The choices go away once it is saved.
  await expect(page.getByRole("radio", { name: "Use this one" })).toHaveCount(0);
};
test("a contradicting notification can take the place of the recorded one, and back again", async () => {
  await page.goto("/held");
  const waits = page.getByRole("link", { name: "Contradicts what is recorded" });
  await waits.click();
  await expect(page.getByText(/fits what is recorded, not this one/)).toBeVisible();
  await useIt("The bank sent a correction.");
  await expect(page.getByRole("main").getByText("₦2,300,000").first()).toBeVisible();
  await cash(page, ALPHA, "₦55,000");
  await page.goto("/held");
  await expect(waits).toHaveCount(0);
  await page.getByRole("listitem").filter({ hasText: "was used instead" }).getByRole("link").click();
  await page.getByRole("button", { name: "Undo this decision" }).click();
  await useIt("The first one was right.");
  await cash(page, ALPHA, "₦955,000");
});

test("a payment that failed after all stops counting", async () => {
  await bringIn({
    name: "failed-later.eml",
    mimeType: "message/rfc822",
    buffer: Buffer.from(
      [
        "From: Bank A Alerts <alerts@bank-a.example>",
        "To: portfolio-alerts@bas-finance.example",
        "Date: Fri, 01 Jan 2027 17:00:00 +0100",
        "Subject: Bank A Debit Attempt - unsuccessful - Acct *1234",
        "Message-ID: <failed-later@test.example>",
        "Content-Type: text/plain; charset=utf-8",
        "",
        "Account: ******1234",
        "Transaction Type: DEBIT",
        "Amount: NGN 4,900,000.00",
        "Transaction Date: 01-Jan-2027 12:30 WAT",
        "Narration: Transfer to XYZ Suppliers",
        "Reference: TXN093",
        "Status: FAILED - returned by the other bank",
      ].join("\r\n"),
    ),
  });
  await became("No new transactions from 1 email");
  await page.goto("/held");
  await waiting("The bank says TXN093 failed").click();
  await expect(page.getByRole("row", { name: "Outcome Went through Failed" })).toBeVisible();
  await useIt("The bank confirmed it.");
  await became("Failed payment");
  await cash(page, ALPHA, "₦5,855,000");
});

test("a missing amount can be filled in by a person, and that can be undone", async () => {
  await page.goto("/held");
  await waiting("TXNINCOMPLETE").click();
  await expect(page.getByText(/It looks as if no money moved/)).toBeVisible();
  await page.getByRole("button", { name: "Record it" }).click();
  await expect(page.getByText("Check the 2 answers marked in red.")).toBeVisible();
  await page.getByLabel("Amount").fill("100,000");
  await page.getByLabel("How do you know?").fill("Seen on the bank statement.");
  await page.getByRole("button", { name: "Record it" }).click();
  await expect(page).toHaveURL(/\/transactions\//);
  await expect(page.getByText("Seen on the bank statement.").first()).toBeVisible();
  await cash(page, ALPHA, "₦5,755,000");
  await page.goto("/held");
  await page
    .getByRole("listitem")
    .filter({ hasText: "Seen on the bank statement" })
    .getByRole("link", { name: /^Recorded:/ })
    .click();
  await page.getByRole("button", { name: "Undo this decision" }).click();
  await expect(page.getByRole("button", { name: "Record it" })).toBeVisible();
  await cash(page, ALPHA, "₦5,855,000");
});

test("a new threshold works the alerts out again", async () => {
  await cash(page, HORIZON, "₦10,080,000");
  await expect(page.getByText(/Horizon Trading is ₦5,080,000 above its minimum/).first()).toBeVisible();
  await page.goto("/settings");
  const horizon = page.locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: HORIZON }) });
  await horizon.getByLabel("Minimum liquidity threshold").fill("12,000,000");
  await horizon.getByRole("button", { name: "Save thresholds" }).click();
  await expect(page.getByText(/^Thresholds saved\. \d+ alerts apply now\.$/)).toBeVisible();
  await cash(page, HORIZON, "₦10,080,000");
  await expect(page.getByText(/Horizon Trading is ₦1,920,000 below its minimum/).first()).toBeVisible();
  await page.goto("/alerts");
  await expect(
    page.getByRole("region", { name: HORIZON }).getByRole("heading", { name: /Low liquidity/ }),
  ).toBeVisible();
});

test("none of this changed the organisation’s own portfolio", async ({ browser }) => {
  const home = await as(browser, "lead");
  await cash(home, ALPHA, "₦2,655,000");
  await cash(home, HORIZON, "₦14,880,000");
  await home.goto("/alerts?show=resolved");
  await expect(home.getByText("Nothing resolved yet")).toBeVisible();
});
