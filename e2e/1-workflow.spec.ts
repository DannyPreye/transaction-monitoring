import { expect, test, type Page } from "@playwright/test";
import { as, complaints, file, haveFiles, MAILBOX, TABLE } from "./helpers";

test.skip(!haveFiles, "The files from the brief are not here.");
test.describe.configure({ mode: "serial" });

let page: Page, said: string[];
test.beforeAll(async ({ browser }) => {
  page = await as(browser, "practice");
  said = complaints(page);
});
test.afterAll(() => expect(said).toEqual([]));

const bringIn = async (what: { name: string; mimeType: string; buffer: Buffer }) => {
  await page.goto("/import");
  await page.getByLabel("Choose email files to import").setInputFiles(what);
  await expect(page.getByRole("heading", { name: "Where each email went" })).toBeVisible({ timeout: 30_000 });
};
const cash = async (name: string, amount: string) => {
  await page.goto("/");
  await page.getByRole("link", { name: `Open ${name}` }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(name) })).toBeVisible();
  await expect(page.locator(".fig").first()).toHaveText(amount);
};

test("importing the 200 emails gives 182 transactions and both closing balances", async () => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Nothing imported yet" })).toBeVisible();
  await expect(page.getByText("0 of 5 done")).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "Import emails" }).click();
  await page.getByLabel("Choose email files to import").setInputFiles(file(MAILBOX));
  await expect(page.getByRole("heading", { name: "182 new transactions from 200 emails" })).toBeVisible({
    timeout: 30_000,
  });
  for (const [n, what] of [
    [182, "New transactions"],
    [4, "Waiting for a decision"],
    [1, "Refused by the bank"],
    [6, "Same payment, sent again"],
    [5, "Exact copies"],
    [2, "Not about a payment"],
  ])
    await expect(page.getByRole("link", { name: new RegExp(`^${n}\\s*${what}$`) })).toBeVisible();

  await page.getByRole("link", { name: "See the overview" }).click();
  await expect(page.getByText("1 of 5 done")).toBeVisible();
  await expect(page.locator(".fig").first()).toHaveText("₦17,535,000");
  await cash("Alpha", "₦2,655,000");
  await expect(page.getByText("48 of 48")).toBeVisible();
  await cash("Horizon", "₦14,880,000");
  await expect(page.getByText("89 of 89")).toBeVisible();
});

test("importing again, from either file, changes nothing", async () => {
  await bringIn(file(TABLE));
  await expect(page.getByRole("heading", { name: "Nothing new: every email was already here" })).toBeVisible();
  await bringIn(file(MAILBOX));
  await expect(page.getByRole("heading", { name: "Nothing new: every email was already here" })).toBeVisible();
  await page.goto("/");
  await expect(page.locator(".fig").first()).toHaveText("₦17,535,000");
  await expect(page.getByText("Our estimate from 182 transactions")).toBeVisible();
});

test("the register narrows down, and a transaction leads to its email", async () => {
  await page.goto("/transactions");
  await page.getByLabel("Reference, name, words or amount").fill("TXN026");
  await expect(page).toHaveURL(/q=TXN026/);
  await expect(page.getByRole("main").getByRole("row")).toHaveCount(2);
  await page.getByRole("main").getByRole("row").nth(1).getByRole("link").first().click();
  await expect(page).toHaveURL(/\/transactions\/[0-9a-f-]{36}/);
  await expect(page.getByText("₦395,000").first()).toBeVisible();
  await expect(page.locator(".paper mark").filter({ hasText: "TXN026" }).first()).toBeVisible();

  await page.goto("/transactions?from=2026-12-24&to=2026-12-24&type=debit");
  const rows = page.getByRole("main").getByRole("row");
  await expect(rows.nth(1)).toBeVisible();
  for (const text of (await rows.allInnerTexts()).slice(1)) expect(text).toMatch(/24 Dec[\s\S]*−₦/);
});

test("an alert can be looked into, noted and resolved", async () => {
  await page.goto("/alerts");
  await page.getByRole("link", { name: /The bank refused TXNFAILED/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "A ₦7,500,000 payment was refused" })).toBeVisible();
  await page.getByRole("radio", { name: "Looking" }).click();
  await expect(page.getByRole("radio", { name: "Looking" })).toHaveAttribute("aria-checked", "true");
  await page.getByLabel("What did you find?").fill("Called the company. The supplier was paid the next day.");
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Called the company." })).toBeVisible();

  await page.getByRole("radio", { name: "Resolved" }).click();
  await page.locator("textarea[name=note]").fill("Settled with the supplier.");
  await page.getByRole("button", { name: "Mark as resolved" }).click();
  await expect(page.getByRole("radio", { name: "Resolved" })).toHaveAttribute("aria-checked", "true");
  await page.goto("/alerts?show=resolved");
  await expect(page.getByRole("link", { name: /The bank refused TXNFAILED/ })).toBeVisible();
  await page.goto("/alerts");
  await expect(page.getByRole("link", { name: /The bank refused TXNFAILED/ })).toHaveCount(0);
});

test("AI explains a company, and what does not match the records is taken out", async () => {
  await cash("Alpha", "₦2,655,000");
  await expect(page.getByText("Put together by fixed rules")).toBeVisible();
  await page.getByRole("button", { name: "Explain with AI" }).click();
  await expect(page.getByRole("heading", { name: /What AI makes of it/ })).toBeVisible({ timeout: 30_000 });
  const card = page.locator("#summary");
  await expect(card.getByRole("link", { name: "TXN026" }).first()).toBeVisible();
  await expect(card.getByText("1 statement did not match, so it was taken out.")).toBeVisible();
  await expect(card.getByRole("heading", { name: "A planted mistake" })).toHaveCount(0);

  await card.getByRole("tab", { name: /What to do next/ }).click();
  await card.getByRole("button", { name: "Plan this" }).first().click();
  await expect(card.getByRole("button", { name: "Planned" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /Call Alpha about the refused payment/ })).toBeVisible();
});

test("a question is answered once, with its transactions, and a made-up amount is taken out", async () => {
  await page.goto(`/ask?q=${encodeURIComponent("Why did Alpha fall below its minimum on 26 Dec?")}`);
  await expect(page.getByRole("heading", { name: "Why did Alpha fall below its minimum on 26 Dec?" })).toBeVisible();
  await expect(page.getByText("1 statement did not match what was looked up")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("main").getByRole("link", { name: "TXN026" })).toBeVisible();
  await expect(page.getByText("987,654")).toHaveCount(0);
  await expect(page).toHaveURL(/\/ask$/);
  // Loading the page again shows the saved answer and does not ask, or pay, again.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Asked before" })).toBeVisible();
  await expect(page.locator("summary").filter({ hasText: "Why did Alpha fall below" })).toHaveCount(1);
});

test("a held email can be set aside with a reason, and that can be undone", async () => {
  await page.goto("/held");
  const waiting = page
    .getByRole("link", { name: "The amount cannot be read" })
    .or(page.getByRole("link", { name: "Something is missing" }));
  const before = await waiting.count();
  expect(before).toBeGreaterThan(0);
  await waiting.first().click();
  await expect(page).toHaveURL(/\/emails\//);
  await page.getByRole("radio", { name: "Set it aside" }).click();
  await page.getByLabel("How do you know?").fill("The bank statement shows no such payment.");
  await page.getByRole("button", { name: "Set it aside" }).click();
  // Back to the list, ready for the next one.
  await expect(page).toHaveURL(/\/held$/);
  await expect(waiting).toHaveCount(before - 1);
  await expect(page.getByText("“The bank statement shows no such payment.”")).toBeVisible();
  await page
    .getByRole("link", { name: /^Set aside:/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Undo this decision" }).click();
  await expect(page.getByRole("radio", { name: "Set it aside" })).toBeVisible();
  await page.goto("/held");
  await expect(waiting).toHaveCount(before);
});

test("adding an unknown account reads its waiting email again", async () => {
  await page.goto("/held");
  await page.getByRole("listitem").filter({ hasText: "TXNUNKNOWN" }).getByRole("link").first().click();
  await page.getByLabel("Whose account is it?").selectOption({ label: "A new company" });
  await page.getByLabel("Company name").fill("Gamma Foods");
  await page.getByLabel("Opening balance").fill("1,000,000");
  await page.getByLabel("Minimum balance").fill("600,000");
  await page.getByLabel("Largest single payment").fill("400,000");
  await page.getByRole("button", { name: "Add the account" }).click();
  await expect(page.getByRole("heading", { name: "The account is not known here" })).toHaveCount(0);
  await cash("Gamma", "₦550,000");
  await expect(page.getByText("Gamma is ₦50,000 under its minimum").first()).toBeVisible();
  await page.goto("/");
  await expect(page.locator(".fig").first()).toHaveText("₦18,085,000");
});

test("later emails move the figures: new, late, repeated, contradicting and unknown ones", async () => {
  await page.goto("/settings");
  await page.getByRole("button", { name: "Clear it and start again" }).click();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Nothing imported yet" })).toBeVisible();
  await bringIn(file(MAILBOX));
  await expect(page.getByRole("heading", { name: "182 new transactions from 200 emails" })).toBeVisible();

  const sample = {
    name: "test-emails.mbox",
    mimeType: "application/mbox",
    buffer: await (await page.request.get("/import/sample")).body(),
  };
  await bringIn(sample);
  await expect(page.getByRole("heading", { name: "4 new transactions from 12 emails" })).toBeVisible();
  await cash("Alpha", "₦955,000");
  await cash("Horizon", "₦10,080,000");
  await bringIn(sample);
  await expect(page.getByRole("heading", { name: "Nothing new: every email was already here" })).toBeVisible();
  await cash("Alpha", "₦955,000");
});

test("a new minimum works the alerts out again", async () => {
  await page.goto("/");
  await expect(
    page.getByText("Horizon is ₦5,080,000 above its minimum and has never gone under it.").first(),
  ).toBeVisible();
  await page.goto("/settings");
  const horizon = page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { name: "Horizon Trading" }) });
  await horizon.getByLabel("Minimum balance").fill("12,000,000");
  await horizon.getByRole("button", { name: "Save limits" }).click();
  await expect(page.getByText(/^Limits saved\. \d+ alerts apply now\.$/)).toBeVisible();
  await page.goto("/");
  await expect(page.getByText(/Horizon is ₦1,920,000 under its minimum/).first()).toBeVisible();
  await page.goto("/alerts");
  await expect(page.getByRole("heading", { name: /Cash fell below the minimum/ })).toHaveCount(2);
});
