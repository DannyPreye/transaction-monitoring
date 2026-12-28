import { expect, test, type Page } from "@playwright/test";
import { accessible, as, chatOf, complaints, fits, haveFiles, menu } from "./helpers";

test.skip(!haveFiles, "The files from the brief are not here.");

/** Every page, with a real address for the ones that show one thing. */
async function everyPage(page: Page) {
  const first = async (from: string, link: string) => {
      await page.goto(from);
      return (await page.locator(link).first().getAttribute("href"))!;
    },
    company = await first("/companies", "main a[href^='/companies/']:not([href='/companies/new'])");
  return [
    "/",
    "/companies",
    company,
    `${company}/edit`,
    "/companies/new",
    "/transactions",
    await first("/transactions", "main tr a, main a[href^='/transactions/']:not([download])"),
    "/alerts",
    await first("/alerts", "main a.cover[href^='/alerts/']"),
    "/insights",
    `/insights?about=${company.split("/").at(-1)}`,
    "/report",
    "/import",
    await first("/import", "main a.cover[href^='/import/']"),
    "/import/mailbox",
    "/held",
    await first("/held", "main a.cover[href^='/emails/']"),
    "/setup",
    "/settings",
    "/settings?part=people",
    "/settings?part=banks",
    "/settings?part=portfolio",
    "/settings?part=activity",
    "/password",
    "/nowhere",
  ];
}
const SCREENS = [
  { name: "a computer", width: 1440, height: 900 },
  { name: "a tablet", width: 820, height: 1180, hasTouch: true },
  { name: "a phone", width: 375, height: 740, isMobile: true, hasTouch: true },
];
for (const { name, width, height, ...touch } of SCREENS)
  test(`every page fits ${name}, is accessible and raises no errors`, async ({ browser }) => {
    test.setTimeout(240_000);
    const page = await as(browser, "lead", { viewport: { width, height }, reducedMotion: "reduce", ...touch }),
      said = complaints(page);
    for (const path of await everyPage(page)) {
      await page.goto(path, { waitUntil: "networkidle" });
      await fits(page, width, `${path} on ${name}`);
      await accessible(page, `${path} on ${name}`);
    }
    expect(said.filter((s) => !s.includes("404"))).toEqual([]);
  });

test("the menu shows every page and company, folds away, and opens as a drawer on a phone", async ({ browser }) => {
  const page = await as(browser, "lead", { viewport: { width: 1440, height: 900 } });
  await page.goto("/");
  for (const name of [
    /^Dashboard$/,
    /^Companies$/,
    /^Transactions$/,
    /^Risk alerts/,
    /^AI insights$/,
    /^Reports$/,
    /^Import notifications/,
    /^Settings$/,
    /^Add a company$/,
    /^Alpha Commodities/,
    /^Horizon Trading/,
  ])
    await expect(menu(page).getByRole("link", { name })).toBeVisible();
  await page.getByRole("button", { name: "Fold the menu" }).click();
  await expect(menu(page).getByText("Transactions")).toBeHidden();
  await page.reload();
  // It stays the way it was left.
  await page.getByRole("button", { name: "Unfold the menu" }).click();
  await expect(menu(page).getByText("Transactions")).toBeVisible();

  const phone = await as(browser, "lead", { viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true });
  await phone.goto("/");
  await expect(menu(phone)).toBeHidden();
  await phone.getByRole("button", { name: /menu/i }).first().click();
  await menu(phone).getByRole("link", { name: "Companies", exact: true }).click();
  await expect(phone.getByRole("heading", { level: 1, name: "Companies" })).toBeVisible();
  await expect(menu(phone)).toBeHidden();
});

test("the search box finds a payment, even when Enter comes first, and hands over questions", async ({ browser }) => {
  const page = await as(browser, "lead");
  await page.goto("/");
  await page.keyboard.press("/");
  const box = page.getByRole("combobox");
  await expect(box).toBeFocused();
  await box.fill("TXN026");
  await box.press("Enter");
  await expect(page).toHaveURL(/\/transactions\/[0-9a-f-]{36}/);
  await expect(page.getByText("₦395,000").first()).toBeVisible();

  await page.keyboard.press("Control+k");
  await box.fill("Who does Alpha pay the most?");
  await box.press("Enter");
  await expect(chatOf(page).getByText("Who does Alpha pay the most?")).toBeVisible();
  await expect(chatOf(page).getByText("Checked against 1 look-up")).toBeVisible({ timeout: 30_000 });
  // The page it was asked from is still there.
  await expect(page).toHaveURL(/\/transactions\/[0-9a-f-]{36}/);
});

test("dragging across days on the chart opens those days in the register", async ({ browser }) => {
  const page = await as(browser, "lead", { viewport: { width: 1440, height: 900 } });
  await page.goto("/");
  const day = (n: number) => page.getByRole("link", { name: new RegExp(`${n} December.*transactions?$`) }),
    middle = async (n: number) => {
      const box = (await day(n).boundingBox())!;
      return [box.x + box.width / 2, box.y + 40] as const;
    };
  await day(24).scrollIntoViewIfNeeded();
  const [from, to] = [await middle(24), await middle(26)];
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 8 });
  await page.mouse.up();
  await expect(page).toHaveURL(/from=2026-12-24&to=2026-12-26/);
});
