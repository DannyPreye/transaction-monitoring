import { expect, test, type Page } from "@playwright/test";
import { otherPortfolio } from "../tests/made-up/portfolio";
import { as, cash, complaints, figure, menu, newPortfolio, openPortfolio } from "./helpers";

/** Data the app was never built around: other companies, banks and layouts. Nothing here needs the supplied files. */
test.describe.configure({ mode: "serial" });
let page: Page, said: string[];
test.beforeAll(async ({ browser }) => {
  page = await as(browser, "lead");
  said = complaints(page);
});
test.afterAll(() => expect(said).toEqual([]));

const heading = (name: string | RegExp) => page.getByRole("heading", { level: 1, name });
const csv = (name: string, ...lines: string[]) => ({
  name,
  mimeType: "text/csv",
  buffer: Buffer.from(lines.join("\n")),
});

test("a company is added, and its bank statement is loaded on its own page", async () => {
  await newPortfolio(page, "One new company");
  // From the dashboard, as from the menu.
  await expect(menu(page).getByRole("link", { name: "Add a company" })).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "Add a company" }).first().click();
  await page.getByRole("button", { name: "Add the company" }).click();
  await expect(page.getByText(/^Check the \d+ answers marked in red\.$/)).toBeVisible();
  await page.getByLabel("Company name").fill("Cedar Mills");
  await page.getByLabel("Bank", { exact: true }).fill("Meridian Bank");
  await page.getByLabel("Last four digits of the account").fill("4821");
  await page.getByLabel("Opening balance").fill("5,000,000");
  await page.getByLabel("At the start of").fill("2027-01-01");
  await page.getByLabel("Minimum liquidity threshold").fill("1,000,000");
  await page.getByLabel("Large outgoing transfer threshold").fill("2,000,000");
  await page.getByRole("button", { name: "Add the company" }).click();
  await expect(heading("Cedar Mills")).toBeVisible();
  await expect(page.getByText("It starts with ₦5,000,000 on 1 Jan 2027.")).toBeVisible();

  await page
    .getByLabel("Choose files to import")
    .setInputFiles(
      csv(
        "january.csv",
        "Date,Description,Money in,Money out,Balance",
        '02/01/2027,Diesel for the mill,,"2,500,000.00","2,500,000.00"',
        '03/01/2027,Payment from Oak Stores,"750,000.00",,"3,250,000.00"',
        '04/01/2027,Wages for December,,"2,400,000.00","850,000.00"',
      ),
    );
  await expect(page.getByText("3 new transactions recorded.")).toBeVisible();
  // The page it was loaded on fills in.
  await expect(figure(page, "Estimated balance")).toHaveText("₦850,000");
  await expect(page.getByText("Matches all 3 bank-reported balances")).toBeVisible();
  await expect(page.getByText("Cedar Mills is ₦150,000 below its minimum").first()).toBeVisible();
  await page.goto("/alerts");
  await expect(page.getByRole("heading", { name: /^Low liquidity/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /^Large outgoing transfers?/ })).toBeVisible();
});

test("a notification can be pasted, and is counted once", async () => {
  const paste = async () => {
    await page.goto("/import");
    await page.getByRole("tab", { name: "Paste a notification" }).click();
    await page
      .getByLabel("The notification")
      .fill(
        "Acct: ******4821\nAmt: NGN125,000.00 CR\nDesc: Refund from supplier\nDate: 05-Jan-2027 11:20\nRef: M5551\nBal: NGN975,000.00",
      );
    await page.getByLabel("Bank", { exact: true }).selectOption("Meridian Bank");
    await page.getByRole("button", { name: "Read it" }).click();
  };
  await paste();
  await expect(page).toHaveURL(/\/transactions\//);
  await expect(page.locator(".paper mark").filter({ hasText: "M5551" })).toBeVisible();
  await paste();
  await expect(page.getByText(/is here already, so nothing/)).toBeVisible();
  await cash(page, "Cedar Mills", "₦975,000");
});

test("what was set up wrongly can be corrected", async () => {
  await page.getByRole("link", { name: "Edit", exact: true }).click();
  await page.getByLabel("Company name").fill("Cedar and Sons");
  await page.getByRole("button", { name: "Save the name" }).click();
  await expect(page.getByText("Saved as Cedar and Sons.")).toBeVisible();
  await page.getByLabel("Opening balance").fill("6,000,000");
  await page.getByRole("button", { name: "Save the opening balance" }).click();
  await expect(page.getByText(/^Opening balance saved\./)).toBeVisible();
  await cash(page, "Cedar and Sons", "₦1,975,000");
  // A wrong opening balance shows, because the bank's own balances no longer agree.
  await expect(page.getByText("Matches 0 of 4 bank-reported balances")).toBeVisible();
  await page.goto("/settings?part=banks");
  await page.getByRole("button", { name: "Edit Meridian Bank" }).click();
  await page.getByLabel("Name of the bank").fill("Meridian Trust");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved Meridian Trust.")).toBeVisible();
  await page.goto("/transactions");
  await expect(
    page.getByRole("main").getByRole("row").filter({ hasText: "Meridian Trust ••4821" }).first(),
  ).toBeVisible();
});

test("a portfolio of three other companies loads from one ZIP, with the totals a separate program gives", async () => {
  await newPortfolio(page, "Three other companies");
  await page.goto("/import");
  await page
    .getByLabel("Choose files to import")
    .setInputFiles({ name: "other.zip", mimeType: "application/zip", buffer: Buffer.from(otherPortfolio()) });
  await expect(heading("Set up the accounts in these notifications")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel("Portfolio company")).toHaveCount(3);
  await page.getByRole("button", { name: "Add these 3 accounts and read the notifications" }).click();
  await expect(figure(page, "Estimated balance")).toHaveText("₦17,685,000", { timeout: 30_000 });
  for (const [label, value] of [
    ["Total inflows", "₦97,279,103"],
    ["Total outflows", "₦118,094,103"],
    ["Transaction volume", "120"],
    ["Outstanding risk alerts", "22"],
  ])
    await expect(figure(page, label)).toHaveText(value);
  await cash(page, "Delta Foods", "₦2,750,299");
  await cash(page, "Orion Textiles", "₦9,292,402");
  await cash(page, "Vega Logistics", "₦5,642,299");
  await expect(page.getByText("Matches all 27 bank-reported balances")).toBeVisible();
});

test("portfolios are kept apart, and one of one’s own can be deleted", async () => {
  await openPortfolio(page, "One new company");
  await expect(figure(page, "Transaction volume")).toHaveText("4");
  await expect(menu(page).getByRole("link", { name: /^Delta Foods/ })).toHaveCount(0);
  await openPortfolio(page, "Three other companies");
  await expect(figure(page, "Transaction volume")).toHaveText("120");
  const there = page.url();
  await page.goto("/settings?part=portfolio");
  await page.getByRole("button", { name: "Delete this portfolio" }).click();
  await page.getByRole("button", { name: "Yes, delete it" }).click();
  await expect(page).toHaveURL(there);
  await menu(page)
    .getByRole("button", { name: /^Portfolio / })
    .click();
  await expect(page.getByRole("menuitem", { name: "Three other companies" })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: "One new company" })).toBeVisible();
  // The organisation's own portfolio cannot be deleted by anybody.
  await page.keyboard.press("Escape");
  await page.goto("/settings?part=portfolio");
  await expect(page.getByRole("button", { name: "Delete this portfolio" })).toHaveCount(0);
});

test("a form that was open for another portfolio changes nothing", async () => {
  await openPortfolio(page, "One new company");
  await page.goto("/companies/new");
  await page.getByLabel("Company name").fill("In the wrong place");
  await page.getByLabel("Bank", { exact: true }).selectOption("Meridian Trust");
  await page.getByLabel("Last four digits of the account").fill("1111");
  await page.getByLabel("Opening balance").fill("1");
  await page.getByLabel("At the start of").fill("2027-01-01");
  const tab = await page.context().newPage();
  await tab.goto("/");
  await menu(tab)
    .getByRole("button", { name: /^Portfolio / })
    .click();
  await tab.getByRole("menuitem").first().click();
  await expect(menu(tab).getByRole("button", { name: "Portfolio One new company" })).toHaveCount(0);
  await expect(page.getByText(/was opened in another tab/)).toBeVisible();
  await page.getByRole("button", { name: "Add the company" }).click();
  await expect(page.getByText(/is open now, so nothing was changed\. Reload this page first\./)).toBeVisible();
  await tab.close();
});
