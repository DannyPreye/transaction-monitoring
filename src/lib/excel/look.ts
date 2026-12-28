import { axis } from "../chart";
import type { Kobo } from "../money";
import { BRAND } from "./brand";
import type { Cell, Chart, Sheet, Style } from "./write";

/** The colours of the app. The typeface is one that every copy of Excel has. */
export const C = {
    deep: "#0a2836",
    onDeep: "#bdd4de",
    foam: "#8fd3ee",
    water: "#1b7aa6",
    buoy: "#c9741a",
    link: "#115a7e",
    risk: "#b52e17",
    good: "#186a49",
    muted: "#435d6a",
    hair: "#d2dfe5",
    strong: "#7f9aa6",
    pale: "#eff5f7",
    stripe: "#f6fafb",
    white: "#ffffff",
  },
  hair = { bottom: { style: "thin" as const, color: C.hair } };
/** Every look in the workbook. */
export const S = {
  band: { fill: C.deep },
  rule: { fill: C.foam },
  over: { fill: C.deep, color: C.foam, bold: true, size: 10 },
  title: { fill: C.deep, color: C.white, bold: true, size: 20 },
  small: { fill: C.deep, color: C.white, bold: true, size: 16 },
  sub: { fill: C.deep, color: C.onDeep, size: 10 },
  heading: { bold: true, size: 13 },
  head: { fill: C.deep, color: C.white, bold: true, wrap: true, align: "left", indent: 1 },
  headRight: { fill: C.deep, color: C.white, bold: true, wrap: true, align: "right", indent: 1 },
  cell: { line: hair, align: "left", indent: 1 },
  figure: { line: hair, align: "right" },
  wrap: { line: hair, wrap: true, align: "left", indent: 1 },
  muted: { line: hair, color: C.muted, align: "left", indent: 1 },
  link: { line: hair, color: C.link, underline: true, align: "left", indent: 1 },
  note: { color: C.muted, size: 9 },
  sum: { bold: true, align: "left", indent: 1, line: { top: { style: "thin", color: C.strong } } },
  sumRight: { bold: true, align: "right", line: { top: { style: "thin", color: C.strong } } },
} satisfies Record<string, Style>;

/** How figures are written. Naira without kobo is easier to read, so kobo are shown only when some amount has them. */
export const formats = (kobo: boolean) => {
  const figures = kobo ? "#,##0.00" : "#,##0";
  return {
    /** In a table: nothing is a dash. "_O" leaves room at the right as wide as that letter. */
    table: `${figures}_O;"−"${figures}_O;"–"_O`,
    balance: `${figures}_O;"−"${figures}_O;0_O`,
    naira: `"₦"${figures};"−₦"${figures};"₦0"`,
    change: `"+₦"${figures};"−₦"${figures};"₦0"`,
    net: `"Net "${figures}_O;"Net −"${figures}_O;"Net 0"_O`,
    share: "0.0%_O",
    count: '#,##0_O;#,##0_O;"–"_O',
    day: "d mmm yyyy",
    weekday: "ddd d mmm yyyy",
    month: "mmmm yyyy",
  };
};
export type Formats = ReturnType<typeof formats>;

/** The same look with something changed. Each is made once, so that ten thousand cells share it. */
const variants = new Map<string, Style>();
export function like(style: Style, change: Style): Style {
  const key = JSON.stringify([style, change]);
  if (!variants.has(key)) variants.set(key, { ...style, ...change });
  return variants.get(key)!;
}

export const money = (kobo: Kobo) => kobo / 100,
  /** Leads a formula to another sheet. */
  sheet = (name: string) => `'${name}'!`,
  /** Whether Excel would read a name as a pattern, a comparison or a number when it looks for it. */
  odd = (name: string) => /[*?~\d]|^[<>=]|^(?:true|false)$/i.test(name) || name.length > 200,
  /** About how many lines some text takes in a column of this width. */
  lines = (text: string, width: number) =>
    Math.min(
      20,
      text.split("\n").reduce((a, part) => a + Math.max(1, Math.ceil(part.length / width)), 0),
    ),
  /** The width that the longest of some texts needs, within reason. */
  longest = (texts: Iterable<string>, least: number, most: number) => {
    let n = least;
    for (const t of texts) if (t.length > n) n = t.length;
    return Math.min(most, n);
  };

/** Where a picture has to start for its right side to end with a column. */
function beside(widths: number[], last: number, picture: number) {
  let x = widths.slice(0, last).reduce((a, w) => a + w * 7, 0) - picture;
  for (const [i, w] of widths.entries()) {
    if (x < w * 7) return { column: i + 1, x: Math.max(0, Math.round(x)) };
    x -= w * 7;
  }
  return { column: 1, x: 0 };
}
const brand = Uint8Array.from(atob(BRAND.png), (c) => c.charCodeAt(0));
/** The dark band across the top of every sheet: what this is, and what it covers. */
export function masthead(s: Sheet, widths: number[], title: string, sub: string, over?: string) {
  const row = (text: string | null, style: Style) =>
      widths.map((_, i): Cell => (i === 1 && text ? { value: text, style } : { style: S.band })),
    band = row(null, S.band);
  if (over) {
    s.add(band, 12);
    s.add(row(over, S.over), 17);
    s.add(row(title, S.title), 30);
    s.add(row(sub, S.sub), 18);
    s.add(band, 11);
  } else {
    s.add(row(title, S.small), 31);
    s.add(row(sub, like(S.sub, { top: true })), 20);
  }
  s.add(
    widths.map(() => ({ style: S.rule })),
    3,
  );
  s.pictures.push({
    png: brand,
    row: over ? 3 : 1,
    y: over ? 4 : 14,
    ...beside(widths, widths.length - 1, BRAND.width),
    width: BRAND.width,
    height: BRAND.height,
    about: "Waterline",
  });
}

/** How amounts on the scale of a chart are written, for steps of this size. */
function scaleFormat(step: number) {
  const [by, commas, word] = step >= 1e9 ? [1e9, ",,,", "bn"] : step >= 1e5 ? [1e6, ",,", "m"] : [1e3, ",", "k"],
    places = [0, 1, 2].find((n) => Number.isInteger(Math.round((step / by) * 10 ** n * 1e6) / 1e6)) ?? 2,
    how = `#,##0${places ? `.${"0".repeat(places)}` : ""}${commas}"${word}"`;
  return step < 1e3 ? '"₦"#,##0;"−₦"#,##0;0' : `"₦"${how};"−₦"${how};0`;
}
/** The axis of a chart that has to show amounts from one to the other. */
export function scale(low: Kobo, high: Kobo): Pick<Chart, "top" | "low" | "step" | "format"> {
  const { from, to, marks } = axis(Math.min(0, low), Math.max(high, 100_00)),
    step = money((marks[1] ?? to) - marks[0]);
  return { low: money(from), top: money(to), step, format: scaleFormat(step) };
}
