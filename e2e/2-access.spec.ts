import { expect, test, type Page } from "@playwright/test";
import { as, enter, haveFiles, menu, newPortfolio } from "./helpers";

const id = /[0-9a-f]{8}-[0-9a-f-]{27}/;
const LEAD = "lead@bas-finance.example";
const ofHorizon = /Horizon|HB0\d\d|14,880,000/;
const link = async (page: Page, company: string) =>
  id.exec(
    (await menu(page)
      .getByRole("link", { name: new RegExp(`^${company} `) })
      .getAttribute("href"))!,
  )![0];
const post = (page: Page, path: string, data: object, from = new URL(page.url()).origin) =>
  page.request.post(path, { data, headers: { origin: from } });

test.describe("what one person may see", () => {
  test.skip(!haveFiles, "The files from the brief are not here.");

  test("someone limited to Alpha cannot reach Horizon in any way", async ({ browser }) => {
    // The lead finds real addresses of things that belong to Horizon.
    const lead = await as(browser, "lead");
    await lead.goto("/");
    const [horizon, alpha] = [await link(lead, "Horizon Trading"), await link(lead, "Alpha Commodities")];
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
    await lead.goto("/import");
    const past = (await lead.locator("main a.cover[href^='/import/']").first().getAttribute("href"))!;
    await lead.goto("/held");
    const waiting = (await lead.locator("main a.cover[href^='/emails/']").first().getAttribute("href"))!;
    const said = await (await post(lead, "/api/ask", { question: "How much cash does Horizon have?" })).text();
    const answer = id.exec(said.slice(said.indexOf('"done"')))![0];

    const page = await as(browser, "alpha");
    for (const path of [
      "/",
      "/companies",
      "/transactions",
      "/alerts",
      "/alerts?show=all",
      "/insights",
      "/report",
      "/settings",
      `/companies/${alpha}`,
    ]) {
      expect((await page.goto(path))!.status(), path).toBe(200);
      expect(await page.content(), path).not.toMatch(ofHorizon);
    }
    for (const path of [`/companies/${horizon}`, payment, alert]) {
      expect((await page.goto(path))!.status(), path).toBe(404);
      expect(await page.content(), path).not.toMatch(ofHorizon);
    }
    // Asking for Horizon in a filter, an insight or a report gives Alpha or nothing.
    for (const path of [
      `/transactions?company=${horizon}`,
      `/alerts?company=${horizon}&show=all`,
      `/insights?about=${horizon}`,
      `/report?company=${horizon}`,
      `/settings?company=${horizon}`,
    ]) {
      await page.goto(path);
      expect(await page.content(), path).not.toMatch(ofHorizon);
    }
    for (const path of ["/transactions/export", `/transactions/export?company=${horizon}`])
      expect(await (await page.request.get(path)).text(), path).not.toMatch(ofHorizon);
    expect(await (await page.request.get("/transactions/export")).text()).toContain("TXN091");
    for (const words of ["HB001", "Horizon", "14,880,000"])
      expect(await (await page.request.get(`/api/find?q=${words}`)).text(), words).not.toMatch(ofHorizon);

    // Pages for the lead only send others back.
    for (const path of [
      "/import",
      past,
      "/held",
      waiting,
      "/setup",
      "/companies/new",
      `/companies/${alpha}/edit`,
      "/settings?part=people",
      "/settings?part=banks",
      "/settings?part=portfolio",
      "/settings?part=activity",
    ]) {
      await page.goto(path);
      expect(page.url().endsWith(path), path).toBe(false);
      expect(await page.content(), path).not.toMatch(ofHorizon);
    }

    // AI is given only what this person may see, whatever is asked, and shows nobody else's answers.
    expect(await (await post(page, "/api/insight", { companyId: horizon })).text()).toContain('"error"');
    expect(await (await post(page, "/api/insight", { companyId: null })).text()).toContain("Choose a company.");
    const own = await (await post(page, "/api/ask", { question: "How much cash does Horizon have?" })).text();
    expect(own).toContain('"done"');
    expect(own).not.toMatch(/14,880,000|HB0\d\d/);
    expect(await (await lead.request.get(`/api/ask?id=${answer}`)).json()).toHaveLength(1);
    expect(await (await page.request.get(`/api/ask?id=${answer}`)).json()).toEqual([]);
  });

  test("nobody can open somebody else’s portfolio by forging the cookie that remembers it", async ({ browser }) => {
    const lead = await as(browser, "lead");
    await newPortfolio(lead, "Only mine");
    const mine = (await lead.context().cookies()).find((c) => c.name === "workspace")!;
    expect(mine).toMatchObject({ httpOnly: true, sameSite: "Lax" });
    const other = await as(browser, "alpha");
    await other.context().addCookies([mine]);
    await other.goto("/");
    await expect(other.getByRole("heading", { level: 1, name: "Alpha Commodities" })).toBeVisible();
    expect(await other.content()).not.toContain("Only mine");
  });
});

test("nothing is shown to someone who is not signed in", async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  for (const path of [
    "/",
    "/companies",
    "/companies/new",
    "/transactions",
    "/alerts",
    "/insights",
    "/report",
    "/settings?part=people",
    "/import",
    "/held",
    "/setup",
    "/password",
    "/companies/00000000-0000-4000-8000-000000000000",
    "/transactions/00000000-0000-4000-8000-000000000000",
  ]) {
    await page.goto(path);
    expect(new URL(page.url()).pathname, path).toBe("/login");
  }
  for (const path of ["/transactions/export", "/api/find?q=TXN", "/api/ask"])
    expect((await page.request.get(path)).status(), path).toBe(401);
  for (const [path, data] of [
    ["/api/ask", { question: "Hello" }],
    ["/api/insight", { companyId: null }],
  ] as const) {
    expect((await post(page, path, data)).status(), path).toBe(401);
    expect((await post(page, path, data, "https://somewhere-else.example")).status(), path).toBe(403);
  }
  // There is no way to make an account for oneself, or to talk to the sign-in library directly.
  for (const path of ["/api/auth/sign-up/email", "/api/auth/sign-in/email", "/api/auth/get-session"])
    expect((await post(page, path, { email: "me@example.com", password: "x".repeat(14), name: "Me" })).status()).toBe(
      404,
    );
});

test("a wrong password says no more than it must, and the right one leads to the page that was wanted", async ({
  browser,
}) => {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/alerts?show=all");
  await expect(page).toHaveURL(/\/login\?to=%2Falerts/);
  const said: string[] = [];
  for (const email of [LEAD, "nobody@bas-finance.example"]) {
    await enter(page, email, "not the password at all");
    const problem = page.getByRole("alert").filter({ hasText: /email|password/i });
    await expect(problem).toBeVisible();
    said.push(await problem.innerText());
    // Nothing that was typed is lost but the password.
    await expect(page.getByLabel("Email")).toHaveValue(email);
  }
  expect(said[0]).toBe(said[1]);
  await enter(page, LEAD.toUpperCase(), process.env.E2E_PASSWORD!);
  await expect(page).toHaveURL(/\/alerts/);
  const session = (await page.context().cookies()).filter((c) => /session/.test(c.name));
  expect(session.length).toBeGreaterThan(0);
  for (const c of session) expect(c).toMatchObject({ httpOnly: true, sameSite: "Lax" });
  // Somebody who is signed in has no use for the sign-in page.
  await page.goto("/login");
  await expect(page).toHaveURL(/\/$/);
});

test("signing out ends the session, even for a copy of its cookies", async ({ browser }) => {
  const context = await browser.newContext(),
    page = await context.newPage();
  await page.goto("/login");
  await enter(page, LEAD, process.env.E2E_PASSWORD!);
  await expect(page).toHaveURL(/\/$/);
  const copy = await context.cookies();
  await page.getByRole("button", { name: /Your account/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/transactions");
  await expect(page).toHaveURL(/\/login/);
  await context.addCookies(copy);
  await page.goto("/transactions");
  await expect(page).toHaveURL(/\/login/);
  expect((await page.request.get("/transactions/export")).status()).toBe(401);
});

test("signing in never leads to another website", async ({ browser }) => {
  for (const to of [
    "https://elsewhere.example/",
    "//elsewhere.example",
    "/\\elsewhere.example",
    "javascript:alert(1)",
  ]) {
    const page = await (await browser.newContext()).newPage();
    await page.goto(`/login?to=${encodeURIComponent(to)}`);
    const home = new URL(page.url()).origin;
    await enter(page, LEAD, process.env.E2E_PASSWORD!);
    await expect(page).toHaveURL(`${home}/`);
    await page.context().close();
  }
});

test("every page tells the browser to be careful", async ({ request }) => {
  const h = (await request.get("/login")).headers();
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["content-security-policy"]).toContain("default-src 'self'");
  expect(h).toMatchObject({ "x-content-type-options": "nosniff", "x-frame-options": "DENY" });
  expect(h["x-powered-by"]).toBeUndefined();
});
