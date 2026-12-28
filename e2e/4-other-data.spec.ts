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

test("a company with accounts at two banks is added in one step", async () => {
  await newPortfolio(page, "Two banks");
  await menu(page).getByRole("link", { name: "Add a company" }).click();
  await page.getByLabel("Company name").fill("Baobab Foods");
  await page.getByLabel("Bank", { exact: true }).fill("Meridian Bank");
  await page.getByLabel("Last four digits of the account").fill("4821");
  await page.getByLabel("Opening balance").fill("5,000,000");
  await page.getByLabel("At the start of").fill("2027-01-01");
  await page.getByLabel("Minimum liquidity threshold").fill("1,000,000");
  const another = page.getByRole("button", { name: "Add another bank account" }),
    account = (n: number) => page.getByRole("group", { name: `Bank account ${n}` });
  await another.click();
  await another.click();
  await expect(account(3).getByLabel("Bank", { exact: true })).toBeFocused();
  await account(3).getByLabel("Last four digits of the account").fill("7710");
  // What was typed for the third stays with it when the second is taken out.
  await page.getByRole("button", { name: "Take out bank account 2" }).click();
  await expect(account(3)).toHaveCount(0);
  await expect(account(1).getByLabel("Last four digits of the account")).toHaveValue("4821");
  await expect(account(2).getByLabel("Last four digits of the account")).toHaveValue("7710");
  await expect(account(2).getByLabel("At the start of")).toHaveValue("2027-01-01");
  await account(2).getByLabel("Opening balance").fill("1,500,000");
  await page.getByRole("button", { name: "Add the company" }).click();
  await expect(page.getByText("Check the answer marked in red.")).toBeVisible();
  await expect(account(2).getByText("Enter the bank's name.")).toBeVisible();
  await account(2).getByLabel("Bank", { exact: true }).fill("Harbour Bank");
  await page.getByRole("button", { name: "Add the company" }).click();
  await expect(heading("Baobab Foods")).toBeVisible();
  await expect(page.getByText("It starts with ₦6,500,000 on 1 Jan 2027.")).toBeVisible();

  // A statement that names no account is only counted once somebody says which one it is for.
  const wages = csv("harbour.csv", "Date,Description,Money in,Money out", '04/01/2027,Wages,,"1,200,000.00"'),
    files = page.getByLabel("Choose files to import");
  await files.setInputFiles(wages);
  await expect(page.getByText(/^This table does not say which account or which bank/)).toBeVisible();
  await page.getByLabel("For a statement that does not name its account").selectOption("Harbour Bank ••7710");
  await files.setInputFiles([]);
  await files.setInputFiles(wages);
  await expect(figure(page, "Estimated balance")).toHaveText("₦5,300,000");
  // Each account keeps its own balance, in the order they were typed in.
  const balances = page.locator("#accounts li");
  await expect(balances).toContainText(/Meridian Bank ••4821\s*₦5,000,000[\s\S]*Harbour Bank ••7710\s*₦300,000/);

  // One more is added where its balances are.
  await page.locator("#accounts").getByRole("button", { name: "Add a bank account" }).click();
  const panel = page.getByRole("dialog", { name: "Add a bank account to Baobab Foods" });
  await panel.getByLabel("Bank", { exact: true }).selectOption("Meridian Bank");
  await panel.getByLabel("Last four digits of the account").fill("9034");
  await panel.getByLabel("Opening balance").fill("700,000");
  await panel.getByRole("button", { name: "Add the account" }).click();
  await expect(page.getByText("Account added to Baobab Foods.")).toBeVisible();
  await expect(figure(page, "Estimated balance")).toHaveText("₦6,000,000");
  await expect(balances).toContainText(/Harbour Bank ••7710\s*₦300,000[\s\S]*Meridian Bank ••9034\s*₦700,000/);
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
