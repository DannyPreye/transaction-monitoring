import { existsSync, readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Browser, type Page } from "@playwright/test";

export type Who = "lead" | "alpha" | "practice";
/** The files from the brief. They are not in the repository. */
export const MAILBOX = "dataset/transaction_alerts.mbox",
  TABLE = "dataset/transaction_alerts_raw.csv";
export const haveFiles = existsSync(MAILBOX) && existsSync(TABLE);
export const file = (path: string) => ({
  name: path.split("/").at(-1)!,
  mimeType: "text/plain",
  buffer: readFileSync(path),
});

const sessions = new Map<Who, Awaited<ReturnType<Awaited<ReturnType<Browser["newContext"]>>["storageState"]>>>();
/** A window for one of the demo logins. Each signs in once, and later windows reuse that session. */
export async function as(
  browser: Browser,
  who: Who,
  options: Parameters<Browser["newContext"]>[0] = {},
): Promise<Page> {
  const known = sessions.get(who),
    context = await browser.newContext({ ...options, ...(known && { storageState: known }) }),
    page = await context.newPage();
  if (!known) {
    await page.goto("/login");
    await page.getByLabel("Email").fill(`${who}@bas-finance.example`);
    await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_PASSWORD!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("link", { name: "Waterline, overview" })).toBeVisible();
    sessions.set(who, await context.storageState());
  }
  return page;
}

/** Everything a page complains about in the browser console. */
export function complaints(page: Page) {
  const list: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") list.push(m.text().slice(0, 300));
  });
  page.on("pageerror", (e) => list.push(e.message));
  return list;
}
export async function accessible(page: Page, where: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    violations.map(
      (v) =>
        `${where}: ${v.id} on ${v.nodes
          .slice(0, 3)
          .map((n) => n.target.join(" "))
          .join(" | ")}`,
    ),
  ).toEqual([]);
}
/** Nothing may run past the edge of the screen. A phone's own idea of its width grows with the page, so it is given. */
export async function fits(page: Page, width: number, where: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth), where).toBeLessThanOrEqual(width);
}
