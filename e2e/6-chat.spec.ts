import { expect, test } from "@playwright/test";
import { accessible, as, chatOf, complaints, haveFiles } from "./helpers";

test.skip(!haveFiles, "The files from the brief are not here.");
const SLOW = { timeout: 30_000 };

for (const [name, view] of [
  ["a computer", { viewport: { width: 1366, height: 768 } }],
  ["a phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
] as const)
  test(`the chat answers from the records on every page, on ${name}`, async ({ browser }) => {
    const page = await as(browser, "lead", view),
      said = complaints(page),
      chat = chatOf(page),
      open = page.getByRole("button", { name: "Ask AI", exact: true }),
      box = chat.getByLabel("Your question"),
      checked = chat.getByText(/^Checked against \d+ look-up/);
    for (const path of [
      "/",
      "/companies",
      "/transactions",
      "/alerts",
      "/insights",
      "/report",
      "/import",
      "/settings",
    ]) {
      await page.goto(path);
      await expect(open, path).toBeVisible();
    }
    await page.goto("/");
    await open.click();
    await expect(box).toBeFocused();
    await box.fill("Why did Alpha fall below its minimum?");
    await box.press("Enter");
    await expect(checked).toHaveCount(1, SLOW);
    await accessible(page, "the chat");
    await box.fill("And what happened after that?");
    await chat.getByRole("button", { name: "Send" }).click();
    await expect(checked).toHaveCount(2, SLOW);
    // A made-up amount never reaches the person, and the statement with it is counted.
    await expect(chat.getByText("987,654")).toHaveCount(0);
    await expect(chat.getByText("1 statement did not match what was looked up").first()).toBeVisible();

    // The conversation is still there after a transaction from it was opened, and after loading the page again.
    await chat.getByRole("link", { name: "TXN026" }).last().click();
    await expect(page).toHaveURL(/\/transactions\//);
    await expect(chat).toBeVisible({ visible: !("isMobile" in view) });
    await page.reload();
    if (!(await chat.isVisible())) await open.click();
    await expect(checked).toHaveCount(2);
    await page.keyboard.press("Escape");
    await expect(chat).toBeHidden();
    await expect(open).toBeFocused();

    // On an alert, "this alert" means the one that is open.
    await page.goto("/alerts");
    await page.locator("main a.cover[href^='/alerts/']").first().click();
    await expect(page).toHaveURL(/\/alerts\/[0-9a-f-]{36}/);
    const alert = page.url();
    await page.getByRole("button", { name: "Ask AI what led to it" }).click();
    await expect(chat.getByText("Why was this alert raised, and what led to it?")).toBeVisible();
    await expect(checked).toHaveCount(3, SLOW);
    await expect(chat.getByText("You can ask about “this alert”.")).toBeVisible();
    expect(page.url()).toBe(alert);
    await chat.getByRole("button", { name: "Start again" }).click();
    await expect(checked).toHaveCount(0);
    await chat.getByRole("button", { name: "Close the chat" }).click();
    await expect(chat).toBeHidden();
    expect(said).toEqual([]);
  });

test("somebody else who signs in on the same computer does not see the conversation", async ({ browser }) => {
  const lead = await as(browser, "lead");
  await lead.goto("/");
  await lead.getByRole("button", { name: "Ask AI", exact: true }).click();
  await chatOf(lead).getByLabel("Your question").fill("How is Horizon doing?");
  await chatOf(lead).getByLabel("Your question").press("Enter");
  await expect(chatOf(lead).getByText(/^Checked against/)).toBeVisible(SLOW);
  const kept = await lead.evaluate(() => JSON.stringify(sessionStorage));
  // Only the numbers of the answers are kept in the browser, and none of their words.
  expect(kept).not.toMatch(/Horizon|₦/);
  const alpha = await as(browser, "alpha");
  await alpha.goto("/");
  await alpha.evaluate((all) => {
    for (const [k, v] of Object.entries(JSON.parse(all) as Record<string, string>)) sessionStorage.setItem(k, v);
  }, kept);
  await alpha.reload();
  await alpha.getByRole("button", { name: "Ask AI", exact: true }).click();
  await expect(chatOf(alpha).getByText("Ask in your own words")).toBeVisible();
  await expect(chatOf(alpha).getByText("How is Horizon doing?")).toHaveCount(0);
});
