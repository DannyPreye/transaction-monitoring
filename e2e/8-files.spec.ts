import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { extractText, getDocumentProxy } from "unpdf";
import { readWorkbook } from "../tests/workbook";
import { accessible, as, complaints, fits, haveFiles, menu } from "./helpers";

/** What a person can take away: the monitoring report as a PDF, and the transactions as an Excel workbook. */
test.skip(!haveFiles, "The files from the brief are not here.");
test.describe.configure({ mode: "serial" });

const id = /[0-9a-f]{8}-[0-9a-f-]{27}/,
  ofHorizon = /Horizon|HB\d{3}|14,880,000/,
  EXCEL = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
/** Presses a button that saves a file, and opens the file. */
async function saved(page: Page, button: string) {
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: button, exact: true }).click(),
  ]);
  return { name: file.suggestedFilename(), bytes: new Uint8Array(await readFile(await file.path())) };
}
/** What a program can read from a PDF. It gets a copy, because it keeps what it is given. */
const wordsOf = async (pdf: Uint8Array) =>
  (await extractText(await getDocumentProxy(pdf.slice()), { mergePages: true })).text.replace(/\s+/g, " ");
const companyId = async (page: Page, name: string) =>
  id.exec(
    (await menu(page)
      .getByRole("link", { name: new RegExp(`^${name} `) })
      .getAttribute("href"))!,
  )![0];

test("AI writes a report on a company, and it is saved as a real PDF", async ({ browser }) => {
  const page = await as(browser, "lead"),
    said = complaints(page);
  await page.goto("/report");
  await page.getByRole("link", { name: "Alpha Commodities", exact: true }).last().click();
  const report = page.getByRole("article", { name: "Alpha Commodities" });
  await expect(report).toBeVisible();
  // Before AI has written one there is a report all the same, and it says who put it into words.
  await expect(report.getByText("Put together from figures the app worked out, without AI.")).toBeVisible();
  const before = await saved(page, "Download PDF");
  expect(before.name).toMatch(/^alpha-commodities-report-2026-12-31\.pdf$/);
  expect(await wordsOf(before.bytes)).toContain("₦2,655,000");

  await page.getByRole("button", { name: "Write the report with AI" }).click();
  // It says so at the top, and again where it explains how it was made.
  await expect(report.getByText(/1 statement did not match and was taken out\./)).toHaveCount(2, { timeout: 30_000 });
  await expect(report.getByText("Alpha can pay its way today, but only just")).toBeVisible();
  // The mistake that the stand-in plants is nowhere.
  await expect(page.getByText("123,456,789")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /with AI$/ })).toHaveCount(0);
  for (const name of [
    "Executive summary",
    "Financial position and liquidity",
    "Cash flow",
    "Where money comes from and where it goes",
    "Risk assessment",
    "Unusual activity",
    "Recommendations",
    "Questions for the company",
    "Basis of this report",
    "Transactions cited",
  ])
    await expect(
      page.getByRole("navigation", { name: "Contents of the report" }).getByRole("link", { name }),
    ).toBeVisible();

  const { name, bytes } = await saved(page, "Download PDF"),
    words = await wordsOf(bytes);
  expect(name).toBe(before.name);
  expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
  for (const part of ["Alpha can pay its way today", "₦2,655,000", "TXNFAILED", "Figure 1", "Table 1", "Page 2 of"])
    expect(words, part).toContain(part);
  expect(words).not.toMatch(/123,456,789|Horizon|HB\d{3}/);
  // A reference in the report opens the transaction.
  await report.getByRole("link", { name: "TXN026" }).first().click();
  await expect(page).toHaveURL(/\/transactions\/[0-9a-f-]{36}/);
  expect(said).toEqual([]);
});

for (const [name, width, height, touch] of [
  ["a computer", 1366, 768, {}],
  ["a small phone", 360, 740, { isMobile: true, hasTouch: true }],
] as const)
  test(`the report that AI wrote fits ${name} and is accessible`, async ({ browser }) => {
    const page = await as(browser, "lead", { viewport: { width, height }, reducedMotion: "reduce", ...touch });
    await page.goto("/");
    const alpha = await page.request.get("/companies").then(async (r) => {
      const html = await r.text();
      return id.exec(html.slice(html.indexOf("/companies/")))![0];
    });
    await page.goto(`/report?company=${alpha}`, { waitUntil: "networkidle" });
    await expect(page.getByRole("article")).toBeVisible();
    await fits(page, width, `the report on ${name}`);
    await accessible(page, `the report on ${name}`);
  });

test("the report on the whole portfolio is for the lead, and stays closed to others", async ({ browser }) => {
  const lead = await as(browser, "lead");
  await lead.goto("/report");
  await lead.getByRole("button", { name: "Write the report with AI" }).click();
  await expect(lead.getByText("Alpha needs attention first")).toBeVisible({ timeout: 30_000 });
  const { name, bytes } = await saved(lead, "Download PDF"),
    words = await wordsOf(bytes);
  expect(name).toMatch(/portfolio-report-2026-12-31\.pdf$/);
  for (const part of ["Company by company", "Alpha Commodities", "Horizon Trading", "₦17,535,000"])
    expect(words, part).toContain(part);
  const file = await lead
      .getByRole("link", { name: /^PDF of the report written/ })
      .first()
      .getAttribute("href"),
    whole = id.exec(file!)![0],
    horizon = await companyId(lead, "Horizon Trading");

  // Somebody who is limited to Alpha gets that company's reports and nothing else, by any address.
  const alpha = await as(browser, "alpha");
  await alpha.goto("/report");
  await expect(alpha.getByRole("article", { name: "Alpha Commodities" })).toBeVisible();
  expect(await alpha.content()).not.toMatch(ofHorizon);
  expect(await wordsOf(new Uint8Array(await (await alpha.request.get("/report/pdf")).body()))).not.toMatch(ofHorizon);
  for (const path of [`/report/${whole}/pdf`, `/report/pdf?company=${horizon}`, "/report/nothing/pdf"]) {
    const answer = await alpha.request.get(path);
    expect(answer.status(), path).toBe(404);
    expect(await answer.text(), path).not.toMatch(ofHorizon);
  }
  await alpha.goto(`/report?report=${whole}`);
  expect(await alpha.content()).not.toMatch(ofHorizon);
  const ask = async (companyId: string | null) =>
    (
      await alpha.request.post("/api/report", {
        data: { companyId },
        headers: { origin: new URL(alpha.url()).origin },
      })
    ).text();
  expect(await ask(horizon)).toContain('"error"');
  // For someone who sees one company, everything they may see is that company.
  const own = id.exec(await ask(null))![0];
  expect(own).not.toBe(whole);
  expect(await wordsOf(new Uint8Array(await (await alpha.request.get(`/report/${own}/pdf`)).body()))).not.toMatch(
    ofHorizon,
  );
});

test("the transactions on the screen are saved as an Excel workbook, narrowed down in the same way", async ({
  browser,
}) => {
  const page = await as(browser, "lead");
  await page.goto("/transactions");
  const all = await saved(page, "Export to Excel"),
    book = readWorkbook(all.bytes);
  expect(all.name).toMatch(/portfolio-transactions-2026-12-31\.xlsx$/);
  expect(book.names).toEqual([
    "Summary",
    "Transactions",
    "By day",
    "By category",
    "By counterparty",
    "About this file",
  ]);
  const total = (ref: string) => book.sheets.get("Transactions")!.cell(ref);
  expect([total("B4"), total("K4"), total("L4")]).toEqual(["182 shown", 238_600_000, 244_065_000]);

  await page.goto(`/transactions?company=${await companyId(page, "Alpha Commodities")}&type=debit&from=2026-12-24`);
  const shown = parseInt(await page.getByText(/^\d+ of \d+ transactions$/).innerText()),
    some = await saved(page, "Export to Excel"),
    { sheets, words } = readWorkbook(some.bytes),
    rows = sheets.get("Transactions")!.rows.slice(6);
  expect(some.name).toBe("alpha-commodities-transactions-2026-12-31.xlsx");
  expect(shown).toBeGreaterThan(5);
  expect(rows).toHaveLength(shown);
  expect(new Set(rows.map((r) => r[8]))).toEqual(new Set(["Debit"]));
  expect(words.join(" ")).not.toMatch(ofHorizon);
  // The same rows as the CSV has.
  const csv = await (
    await page.request.get(new URL(page.url()).href.replace("/transactions?", "/transactions/export?"))
  ).text();
  for (const r of rows) expect(csv).toContain(String(r[4]));
  expect(csv.trim().split("\n")).toHaveLength(shown + 1);
});

test("nobody gets a file without signing in, or about a company that is not theirs", async ({ browser }) => {
  const lead = await as(browser, "lead");
  await lead.goto("/");
  const horizon = await companyId(lead, "Horizon Trading"),
    out = await (await browser.newContext()).newPage(),
    alpha = await as(browser, "alpha");
  for (const path of [
    "/transactions/excel",
    `/transactions/excel?company=${horizon}`,
    "/report/pdf",
    `/report/pdf?company=${horizon}`,
    "/report/00000000-0000-4000-8000-000000000000/pdf",
  ]) {
    const answer = await out.request.get(path);
    expect(answer.status(), path).toBe(401);
    expect(await answer.text()).toBe("Sign in first.");
  }
  for (const path of ["/transactions/excel", `/transactions/excel?company=${horizon}`, "/transactions/excel?q=HB0"]) {
    const answer = await alpha.request.get(path);
    expect(answer.headers()).toMatchObject({ "content-type": EXCEL, "cache-control": "private, no-store" });
    expect(Object.values(readWorkbook(new Uint8Array(await answer.body())).parts).join(""), path).not.toMatch(
      /Horizon|HB\d{3}/,
    );
  }
});
