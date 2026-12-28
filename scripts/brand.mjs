/**
 * Makes src/lib/excel/brand.ts: the app's name and mark as a small picture for the top of a workbook. Excel has no
 * typeface of its own that comes close, so it is drawn once here. Run it again only when the mark changes:
 *
 *   node scripts/brand.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const [WIDTH, HEIGHT] = [118, 28],
  font = readFileSync("src/app/fonts/archivo-latin.woff2").toString("base64"),
  browser = await chromium.launch({ executablePath: process.env.E2E_BROWSER }),
  page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 3 });
await page.setContent(`<style>
  @font-face { font-family: A; src: url(data:font/woff2;base64,${font}); font-weight: 100 900; font-stretch: 62% 125% }
  body { margin: 0; display: flex; align-items: center; gap: 7px; height: ${HEIGHT}px; font: 680 19px A; letter-spacing: -.02em; color: #fff }
</style><svg width="28" height="28" viewBox="0 0 28 28" fill="none"><path d="M5.6 14a8.4 8.4 0 0 0 16.8 0z" fill="#2f9ccd"/><circle cx="14" cy="14" r="8.4" stroke="#fff" stroke-width="2.6"/><path d="M1.5 14h25" stroke="#fff" stroke-width="2.6"/></svg><span>Waterline</span>`);
await page.evaluate(() => document.fonts.ready);
const wide = await page.evaluate(() => Math.ceil(document.querySelector("span").getBoundingClientRect().right)),
  png = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: wide, height: HEIGHT } });
await browser.close();
writeFileSync(
  "src/lib/excel/brand.ts",
  `/** The app's mark and name in white, made by scripts/brand.mjs. */
export const BRAND = {
  width: ${wide},
  height: ${HEIGHT},
  png: "${png.toString("base64")}",
};
`,
);
console.log(`${wide} by ${HEIGHT}, ${png.length} bytes`);
