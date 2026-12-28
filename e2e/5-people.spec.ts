import { expect, test, type Page } from "@playwright/test";
import { accessible, as, complaints, enter, haveFiles, menu } from "./helpers";

/** People, passwords and banks, all managed in the app by a lead. */
test.skip(!haveFiles, "The files from the brief are not here.");
test.describe.configure({ mode: "serial" });

const ADA = "ada@bas-finance.example",
  OWN = "lantern river 48 stone",
  NEWER = "copper kettle on a hill";
let lead: Page, ada: Page, said: string[], once: string;
test.beforeAll(async ({ browser }) => {
  lead = await as(browser, "lead");
  ada = await (await browser.newContext()).newPage();
  said = complaints(lead);
});
test.afterAll(() => expect(said).toEqual([]));
const person = () => lead.getByRole("listitem").filter({ hasText: ADA });
const choose = async (page: Page, password: string, again = password) => {
  await page.getByLabel("New password", { exact: true }).fill(password);
  await page.getByLabel("New password again", { exact: true }).fill(again);
  await page.getByRole("button", { name: "Save the password" }).click();
};

test("a lead adds a person, who must choose their own password before anything else", async () => {
  await lead.goto("/settings?part=people");
  await lead.getByRole("button", { name: "Add a person" }).click();
  await lead.getByRole("button", { name: "Add this person" }).click();
  await expect(lead.getByText(/^Check the \d answers marked in red\.$/)).toBeVisible();
  await lead.getByLabel("Name", { exact: true }).fill("Ada Obi");
  await lead.getByLabel("Work email").fill(ADA);
  await lead.getByRole("checkbox", { name: "Horizon Trading" }).check();
  await lead.getByRole("button", { name: "Add this person" }).click();
  once = (await lead.locator("dd.code").innerText()).trim();
  expect(once).toMatch(/^\w{4}-\w{4}-\w{4}-\w{4}$/);
  await accessible(lead, "the one-time password");
  // It is shown this once, and is written nowhere else.
  await lead.reload();
  expect(await lead.content()).not.toContain(once);
  await expect(person().getByText("Has not chosen a password yet")).toBeVisible();
  await lead.goto("/settings?part=activity");
  expect(await lead.content()).not.toContain(once);

  await ada.goto("/alerts");
  await enter(ada, ADA, once);
  await expect(ada).toHaveURL(/\/password\?to=%2Falerts/);
  for (const path of ["/", "/transactions", "/settings"]) {
    await ada.goto(path);
    expect(new URL(ada.url()).pathname, path).toBe("/password");
  }
  expect((await ada.request.get("/api/find?q=HB")).status()).toBe(401);
  expect((await ada.request.get("/transactions/export")).status()).toBe(401);
  await ada.goto("/");
  await choose(ada, "short", "shorter");
  await expect(ada.getByText(/12 characters/).first()).toBeVisible();
  await choose(ada, once);
  await expect(ada.getByText("Check the answer marked in red.")).toBeVisible();
  await choose(ada, OWN);
  await expect(ada.getByRole("heading", { level: 1, name: "Horizon Trading" })).toBeVisible();
  await expect(menu(ada).getByRole("link", { name: /^Import notifications/ })).toHaveCount(0);
  expect(await ada.content()).not.toContain("Alpha Commodities");
});

test("the one-time password stops working, and a changed password signs out everywhere else", async ({ browser }) => {
  const elsewhere = await (await browser.newContext()).newPage();
  await elsewhere.goto("/login");
  await enter(elsewhere, ADA, once);
  await expect(elsewhere.getByText("That email and password do not match an account.")).toBeVisible();
  await enter(elsewhere, ADA, OWN);
  await expect(elsewhere.getByRole("heading", { level: 1, name: "Horizon Trading" })).toBeVisible();

  await ada.goto("/password");
  await ada.getByLabel("Your password now", { exact: true }).fill("not my password now");
  await choose(ada, NEWER);
  await expect(ada.getByText("Check the answer marked in red.")).toBeVisible();
  await ada.getByLabel("Your password now", { exact: true }).fill(OWN);
  await choose(ada, NEWER);
  await expect(ada.getByText("Your password is changed, and you are signed out everywhere else.")).toBeVisible();
  await elsewhere.goto("/transactions");
  await expect(elsewhere).toHaveURL(/\/login/);
  await enter(elsewhere, ADA, OWN);
  await expect(elsewhere.getByText("That email and password do not match an account.")).toBeVisible();
  await ada.goto("/transactions");
  await expect(ada.getByRole("heading", { level: 1, name: "Transactions" })).toBeVisible();
});

test("what a person may see changes at once", async () => {
  await lead.goto("/settings?part=people");
  await lead.getByRole("button", { name: "Edit Ada Obi" }).click();
  await lead.getByRole("checkbox", { name: "Horizon Trading" }).uncheck();
  await lead.getByRole("checkbox", { name: "Alpha Commodities" }).check();
  await lead.getByRole("button", { name: "Save", exact: true }).click();
  await expect(lead.getByText("Saved Ada Obi.")).toBeVisible();
  await ada.goto("/transactions");
  expect(await ada.content()).not.toMatch(/Horizon|HB0\d\d/);
  await expect(ada.getByText("91 transactions")).toBeVisible();
});

test("a forgotten password is replaced by a lead, and access can be turned off and on", async () => {
  await lead.goto("/settings?part=people");
  await lead.getByRole("button", { name: "Edit Ada Obi" }).click();
  await lead.getByRole("button", { name: "Make a new password" }).click();
  const next = (await lead.locator("dd.code").innerText()).trim();
  expect(next).not.toBe(once);
  await ada.goto("/transactions");
  await expect(ada).toHaveURL(/\/login/);
  await enter(ada, ADA, NEWER);
  await expect(ada.getByText("That email and password do not match an account.")).toBeVisible();
  await enter(ada, ADA, next);
  await expect(ada).toHaveURL(/\/password/);
  await choose(ada, OWN);
  await expect(ada.getByRole("heading", { level: 1, name: "Transactions" })).toBeVisible();

  await lead.goto("/settings?part=people");
  await lead.getByRole("button", { name: "Edit Ada Obi" }).click();
  await lead.getByRole("button", { name: "Turn access off" }).click();
  await lead.getByRole("button", { name: "Yes, turn it off" }).click();
  await expect(lead.getByText("Ada Obi is signed out and cannot sign in.")).toBeVisible();
  await ada.goto("/transactions");
  await expect(ada).toHaveURL(/\/login/);
  await enter(ada, ADA, OWN);
  await expect(ada.getByText("That email and password do not match an account.")).toBeVisible();
  await lead.reload();
  await expect(person().getByText("Access is off")).toBeVisible();
  await lead.getByRole("button", { name: "Edit Ada Obi" }).click();
  await lead.getByRole("button", { name: "Turn access on" }).click();
  await expect(lead.getByText("Ada Obi can sign in again.")).toBeVisible();
  await enter(ada, ADA, OWN);
  await expect(ada.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(ada).not.toHaveURL(/\/login/);
});

test("guessing a password is stopped after five tries, for that person only", async ({ browser }) => {
  const page = await (await browser.newContext()).newPage(),
    problem = page.getByRole("alert").filter({ hasText: /match|attempts/ });
  await page.goto("/login");
  for (let i = 0; i < 5; i++) {
    await enter(page, ADA, `guess number ${i} of many`);
    await expect(problem).toContainText("do not match an account");
    await page.reload();
  }
  // From now on even the right one is refused for a while.
  await enter(page, ADA, OWN);
  await expect(problem).toContainText("Too many attempts. Wait 15 minutes");
  await page.reload();
  await enter(page, "lead@bas-finance.example", process.env.E2E_PASSWORD!);
  await expect(page).toHaveURL(/\/$/);
  // Somebody who is signed in already is not disturbed.
  await ada.goto("/transactions");
  await expect(ada.getByRole("heading", { level: 1, name: "Transactions" })).toBeVisible();
});

test("a lead cannot lock themselves out", async () => {
  await lead.goto("/settings?part=people");
  await lead.getByRole("button", { name: "Edit Monitoring lead" }).click();
  await expect(lead.getByRole("link", { name: "Change your password" })).toBeVisible();
  await expect(lead.getByRole("button", { name: "Turn access off" })).toHaveCount(0);
  await expect(lead.getByRole("radio", { name: /Analyst/ })).toHaveCount(0);
});

test("which addresses count as a bank’s is decided in the app", async () => {
  await lead.goto("/settings?part=banks");
  await lead.getByRole("button", { name: "Add a bank" }).click();
  await lead.getByLabel("Name of the bank").fill("Harbour Bank");
  await lead.getByLabel("Address its alerts come from").fill("alerts@harbour-bank.example");
  await lead.getByRole("button", { name: "Add the bank" }).click();
  await expect(lead.getByText("Emails from that address now count as Harbour Bank’s.")).toBeVisible();
  await lead.reload();
  await lead.getByRole("button", { name: "Edit Harbour Bank" }).click();
  await lead.getByRole("button", { name: "Remove", exact: true }).click();
  await lead.getByRole("button", { name: "Yes, stop trusting it" }).click();
  await expect(lead.getByText("harbour-bank.example is not trusted any more.")).toBeVisible();
});
