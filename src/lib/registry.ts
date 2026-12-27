import Papa from "papaparse";
import { parseAmount, type Kobo } from "./money";
import { dayOf, parseBankTime } from "./time";

/** One account from a list that came with the emails: whose it is, what it opened with, and the company's limits. */
export type Listed = {
  company: string;
  bank: string;
  last4: string;
  opening: Kobo | null;
  /** The opening balance is for the start of this day. */ openedOn: string | null;
  floor: Kobo | null;
  large: Kobo | null;
};
type Column = keyof Listed;

/** Which column a heading is for. The order matters: "Account name" is the company, "Account suffix" the account. */
const HEADINGS: [Column, RegExp][] = [
  ["company", /\b(?:company|customer|client|borrower|business)\b|\baccount name\b|^name$/i],
  ["openedOn", /\bdate\b|\bas at\b/i],
  ["opening", /\bopening\b/i],
  ["floor", /\b(?:floor|minimum|min|low)\b/i],
  ["large", /\b(?:large|largest|outgoing|maximum|max)\b/i],
  ["last4", /\b(?:account|acct|a\/c|suffix|digits)\b/i],
  ["bank", /\bbank\b/i],
];
const NEEDED: Column[] = ["company", "bank", "last4"];
/** The ways a table can be written in a text file. */
const CUTS: ((line: string) => string[])[] = [
  (l) => l.replace(/^\s*\||\|\s*$/g, "").split("|"),
  (l) => l.split("\t"),
  (l) => l.trim().split(/\s{2,}/),
  (l) => (Papa.parse<string[]>(l).data[0] as string[] | undefined) ?? [],
];

function headed(line: string) {
  for (const cut of CUTS) {
    const at = new Map<Column, number>();
    cut(line).forEach((heading, i) => {
      const column = HEADINGS.find(([c, is]) => is.test(heading.trim()) && !at.has(c))?.[0];
      if (column) at.set(column, i);
    });
    if (at.size > 3 && NEEDED.every((c) => at.has(c))) return { cut, at };
  }
  return null;
}
const DATE = /\b(\d{1,2}(?:st|nd|rd|th)?[-/ ][A-Za-z0-9]{1,9}[-/ ,]+\d{4}|\d{4}-\d{2}-\d{2})\b/;
const dayIn = (text: string) => {
  const said = DATE.exec(text)?.[1].replace(/^(\d+)(?:st|nd|rd|th)/, "$1"),
    at = said && parseBankTime(`${said} 00:00`);
  return at ? dayOf(at) : null;
};
const money = (said: string | undefined): Kobo | null => {
  const a = parseAmount(said ?? "");
  return a.ok ? a.kobo : /^\s*(?:NGN|₦|N)?\s*0+(?:\.0+)?\s*$/i.test(said ?? "") ? 0 : null;
};

/**
 * Finds the table of accounts in a README or a small table. It is read by its headings, by code, and only fills in a
 * form: a person checks it before anything is set up.
 */
export function readList(text: string): Listed[] {
  const lines = text.slice(0, 200_000).split(/\r?\n/),
    out: Listed[] = [];
  for (let i = 0; i < lines.length; i++) {
    const table = lines[i].length < 1000 && headed(lines[i]);
    if (!table) continue;
    // "Company registry (opening of 21 December 2026)" is written once, above the table.
    const day =
      lines
        .slice(Math.max(0, i - 3), i + 1)
        .map(dayIn)
        .findLast(Boolean) ?? null;
    for (i++; i < lines.length && out.length < 500; i++) {
      if (/^[\s|:=+-]+$/.test(lines[i]) && lines[i].trim()) continue;
      const cells = table.cut(lines[i]),
        cell = (c: Column) => (table.at.has(c) ? cells[table.at.get(c)!]?.trim() : undefined),
        digits = /(\d{4})\D*$/.exec(cell("last4") ?? "")?.[1];
      if (!cell("company") || !cell("bank") || !digits) break;
      out.push({
        company: cell("company")!.slice(0, 120),
        bank: cell("bank")!.slice(0, 80),
        last4: digits,
        opening: money(cell("opening")),
        openedOn: dayIn(cell("openedOn") ?? "") ?? day,
        floor: money(cell("floor")),
        large: money(cell("large")),
      });
    }
  }
  return out;
}

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
export const sameName = (a: string, b: string) => plain(a) === plain(b);
