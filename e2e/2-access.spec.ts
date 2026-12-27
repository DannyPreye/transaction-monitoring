import { expect, test } from "@playwright/test";
import { as, haveFiles } from "./helpers";

test.skip(!haveFiles, "The files from the brief are not here.");

const id = /[0-9a-f]{8}-[0-9a-f-]{27}/;
test("someone limited to Alpha cannot reach Horizon in any way", async ({ browser }) => {
  // The lead finds real addresses of things that belong to Horizon.
  const lead = await as(browser, "lead");
  await lead.goto("/");
  const horizon = id.exec((await lead.getByRole("link", { name: "Open Horizon" }).getAttribute("href"))!)![0],
    alpha = id.exec((await lead.getByRole("link", { name: "Open Alpha" }).getAttribute("href"))!)![0];
  await lead.goto(`/transactions?company=${horizon}`);
  const payment = (await lead
    .getByRole("main")
    .getByRole("row")
    .nth(1)
    .getByRole("link")
    .first()
    .getAttribute("href"))!;
  await lead.goto(`/alerts?company=${horizon}`);
  const alert = (await lead.locator("main a.cover[href^='/alerts/']").first().getAttribute("href"))!;
  await lead.goto(payment);
  await expect(lead.getByText("Horizon Trading").first()).toBeVisible();

  const page = await as(browser, "alpha");
  for (const path of [
    "/",
    "/transactions",
    "/alerts",
    "/alerts?show=all",
    "/ask",
    "/report",
    "/settings",
    `/companies/${alpha}`,
  ]) {
    const answer = await page.goto(path);
    expect(answer!.status(), path).toBe(200);
    expect(await page.content(), path).not.toMatch(/Horizon|HB0\d\d|14,880,000/);
  }
  for (const path of [`/companies/${horizon}`, payment, alert]) {
    const answer = await page.goto(path);
    expect(answer!.status(), path).toBe(404);
    expect(await page.content(), path).not.toMatch(/Horizon|HB0\d\d|14,880,000/);
  }
  // Asking for Horizon in a filter or a report gives Alpha or nothing.
  for (const path of [
    `/transactions?company=${horizon}`,
    `/alerts?company=${horizon}&show=all`,
    `/report?company=${horizon}`,
  ]) {
    await page.goto(path);
    expect(await page.content(), path).not.toMatch(/Horizon Trading|HB0\d\d|14,880,000/);
  }
  const file = await (await page.request.get("/transactions/export")).text();
  expect(file).toContain("TXN091");
  expect(file).not.toMatch(/Horizon|HB0/);
  expect(await (await page.request.get(`/transactions/export?company=${horizon}`)).text()).not.toMatch(/Horizon|HB0/);

  // Pages for the lead only send others back.
  for (const path of ["/import", "/held", "/import/sample"]) {
    await page.goto(path).catch(() => {});
    expect(new URL(page.url()).pathname, path).not.toBe(path === "/import/sample" ? "" : path);
  }

  // AI is given only what this person may see, whatever is asked.
  const origin = new URL(page.url()).origin,
    post = (path: string, data: object, from = origin) => page.request.post(path, { data, headers: { origin: from } });
  expect(await (await post("/api/insight", { companyId: horizon })).text()).toContain("error");
  expect(await (await post("/api/insight", { companyId: null })).text()).toContain("Choose a company.");
  const answer = await (await post("/api/ask", { question: "How much cash does Horizon have?", follow: false })).text();
  expect(answer).toContain('"done"');
  expect(answer).not.toMatch(/14,880,000|HB0\d\d/);
  expect(
    (await post("/api/ask", { question: "Hello", follow: false }, "https://somewhere-else.example")).status(),
  ).toBe(403);
});

test("another workspace cannot reach this one", async ({ browser }) => {
  const lead = await as(browser, "lead");
  await lead.goto("/");
  const company = (await lead.getByRole("link", { name: "Open Alpha" }).getAttribute("href"))!;
  await lead.goto("/import");
  const past = (await lead.locator("main a[href^='/import/']").first().getAttribute("href"))!;
  const other = await as(browser, "practice");
  for (const path of [company, past]) expect((await other.goto(path))!.status(), path).toBe(404);
});

test("nothing is shown to someone who is not signed in", async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  for (const path of ["/", "/transactions", "/alerts", "/ask", "/report", "/settings", "/import", "/held"]) {
    await page.goto(path);
    expect(new URL(page.url()).pathname, path).toBe("/login");
  }
  expect((await page.request.get("/transactions/export")).status()).toBe(401);
  const origin = new URL(page.url()).origin;
  expect(
    (await page.request.post("/api/ask", { data: { question: "Hello", follow: false }, headers: { origin } })).status(),
  ).toBe(401);
  expect((await page.request.post("/api/insight", { data: { companyId: null }, headers: { origin } })).status()).toBe(
    401,
  );
});

test("a wrong password says no more than it must, and signing out ends the session", async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/login?to=%2Falerts");
  for (const email of ["lead@bas-finance.example", "nobody@bas-finance.example"]) {
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill("not the password at all");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /email|password/i })).toBeVisible();
  }
  await page.getByLabel("Email").fill("lead@bas-finance.example");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/alerts$/);
  await page.getByRole("button", { name: /Your account/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/transactions");
  await expect(page).toHaveURL(/\/login/);
});
