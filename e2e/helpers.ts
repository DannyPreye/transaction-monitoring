import { existsSync, readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Browser, type Page } from "@playwright/test";

/** The two people that setup/organisation.json starts with. */
export type Who = "lead" | "alpha";
/** The files from the brief. They are not in the repository. */
export const README = "dataset/README.txt",
  MAILBOX = "dataset/transaction_alerts.mbox",
  TABLE = "dataset/transaction_alerts_raw.csv";
export const haveFiles = [README, MAILBOX, TABLE].every(existsSync);
export type Upload = { name: string; mimeType: string; buffer: Buffer };
export const file = (path: string): Upload => ({
  name: path.split("/").at(-1)!,
  mimeType: "text/plain",
  buffer: readFileSync(path),
});

export async function enter(page: Page, email: string, password: string) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}
const sessions = new Map<Who, Awaited<ReturnType<Awaited<ReturnType<Browser["newContext"]>>["storageState"]>>>();
/** A window for one of the people. Each signs in once, and later windows reuse that session. */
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
    await enter(page, `${who}@bas-finance.example`, process.env.E2E_PASSWORD!);
    await expect(page).not.toHaveURL(/\/login/);
    sessions.set(who, await context.storageState());
  }
  return page;
}

export const menu = (page: Page) => page.getByRole("navigation", { name: "Main", exact: true });
/** Makes an empty portfolio of one's own and opens it. */
export async function newPortfolio(page: Page, name: string) {
  await page.goto("/");
  await menu(page)
    .getByRole("button", { name: /^Portfolio / })
    .click();
  await page.getByRole("menuitem", { name: "New portfolio" }).click();
  await page.getByLabel("Name of the portfolio").fill(name);
  await page.getByRole("button", { name: "Create it" }).click();
  await expect(page.getByRole("heading", { name: `${name} is ready for its first company` })).toBeVisible();
}
export async function openPortfolio(page: Page, name: string) {
  await menu(page)
    .getByRole("button", { name: /^Portfolio / })
    .click();
  await page.getByRole("menuitem", { name }).click();
  await expect(menu(page).getByRole("button", { name: `Portfolio ${name}` })).toBeVisible();
}
/** One of the headline figures of a dashboard. */
export const figure = (page: Page, label: string) =>
  page
    .locator("main dl > div")
    .filter({ has: page.getByRole("link", { name: label, exact: true }) })
    .locator("dd")
    .first();
/** Opens a company from the menu, and checks what the page says it has now. */
export async function cash(page: Page, company: string, amount: string) {
  await page.goto("/");
  await menu(page)
    .getByRole("link", { name: new RegExp(`^${company} `) })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: company, exact: true })).toBeVisible();
  await expect(figure(page, "Estimated balance")).toHaveText(amount);
}
export const chatOf = (page: Page) => page.getByRole("dialog", { name: "Ask about your records" });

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
  expect(await page.evaluate(crowded), where).toEqual([]);
}
/** Runs in the page: text that is wider than its own box, so it runs into its neighbour, and figures cut in two. */
function crowded() {
  const found = new Set<string>(),
    hidden = "svg, .sr-only, [aria-hidden=true]",
    seen = (e: Element) => e.getBoundingClientRect().width > 2;
  for (const e of document.querySelectorAll<HTMLElement>("body *")) {
    const look = getComputedStyle(e),
      says = [...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim());
    if (!says || look.display === "inline" || look.overflowX !== "visible" || !seen(e) || e.closest(hidden)) continue;
    if (e.scrollWidth > e.clientWidth + 1) found.add(`too wide: ${e.textContent!.trim().slice(0, 80)}`);
  }
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const text = texts.currentNode as Text;
    // The bank's own email is shown as it came.
    if (!seen(text.parentElement!) || text.parentElement!.closest(`${hidden}, .paper`)) continue;
    for (const m of text.data.matchAll(/₦[\d,.]*\d|\b[A-Z]{2,}\d{2,}\b/g)) {
      const part = document.createRange();
      part.setStart(text, m.index);
      part.setEnd(text, m.index + m[0].length);
      const lines = new Set([...part.getClientRects()].filter((r) => r.width > 0.5).map((r) => Math.round(r.top)));
      if (lines.size > 1) found.add(`cut in two: ${m[0]}`);
    }
  }
  return [...found];
}
