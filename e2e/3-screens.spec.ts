import { expect, test, type Page } from "@playwright/test";
import { accessible, as, complaints, fits, haveFiles } from "./helpers";

test.skip(!haveFiles, "The files from the brief are not here.");

/** Every page, with a real address for the ones that show one thing. */
async function everyPage(page: Page) {
  const first = async (from: string, link: string) => {
    await page.goto(from);
    return (await page.locator(link).first().getAttribute("href"))!;
  };
  return [
    "/",
    await first("/", "main a[href^='/companies/']"),
    "/transactions",
    await first("/transactions", "main tr a, main a[href^='/transactions/']:not([download])"),
    "/alerts",
    await first("/alerts", "main a.cover[href^='/alerts/']"),
    "/import",
    await first("/import", "main a.cover[href^='/import/']"),
    "/held",
    await first("/held", "main a.cover[href^='/emails/']"),
    "/ask",
    "/report",
    "/settings",
    "/nowhere",
  ];
}

test("every page is accessible and quiet on a computer", async ({ browser }) => {
  test.setTimeout(150_000);
  const page = await as(browser, "lead", { viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" }),
    said = complaints(page);
  for (const path of await everyPage(page)) {
    await page.goto(path, { waitUntil: "networkidle" });
    await fits(page, 1440, path);
    await accessible(page, path);
  }
  expect(said.filter((s) => !s.includes("404"))).toEqual([]);
});

test("every page fits a phone", async ({ browser }) => {
  test.setTimeout(150_000);
  const page = await as(browser, "lead", {
    viewport: { width: 375, height: 740 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
  });
  for (const path of await everyPage(page)) {
    await page.goto(path, { waitUntil: "networkidle" });
    await fits(page, 375, path);
    await accessible(page, `${path} on a phone`);
  }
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
  await expect(page.getByRole("heading", { name: "Who does Alpha pay the most?" })).toBeVisible();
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
