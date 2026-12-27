import type { Direction } from "../money";
import type { Part } from "./labels";

/** A label without what does not matter: "transaction_date", "Transaction Date" and "Debit (NGN)", "Debit". */
export const squash = (s: string) =>
  s
    .toLowerCase()
    .replace(/₦/g, "ngn")
    .replace(/_+/g, " ")
    .replace(/[^a-z0-9 ]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(?<=.) (?:ngn|naira)$/, "");

export type Line = {
  label: string;
  /** Where the label itself is in the text. */ labelAt: number;
  labelLength: number;
  value: string;
  /** Where the value is in the text. */ at: number;
  /** How much of the text it covers, when that is not the length of the value. */ length?: number;
};
type Row = { text: string; at: number };
/** The lines of a text without quote marks and bullets, and where each one starts. */
function rowsOf(text: string): Row[] {
  const rows: Row[] = [];
  let at = 0;
  for (const raw of text.split("\n")) {
    const lead = /^[>\s*•·|-]+/.exec(raw)?.[0].length ?? 0;
    rows.push({ text: raw.slice(lead).trimEnd(), at: at + lead });
    at += raw.length + 1;
  }
  return rows;
}
const split = (l: string) => {
  const m = /^([^:\t]{1,40}?)\s*[:\t]\s*(.*)$/.exec(l);
  // "5 Jan 2027, 10:15" is a time, not a label with a value.
  return m && !/\d$/.test(m[1]) ? m : null;
};
const NONE: ReadonlyMap<string, Part> = new Map();

/** The cells of a line that came from a table, each with its place. */
function cellsOf(row: Row): Row[] {
  let at = row.at;
  return row.text.split("\t").map((cell) => {
    const lead = cell.length - cell.trimStart().length,
      its = { text: cell.trim(), at: at + lead };
    at += cell.length + 1;
    return its;
  });
}
/**
 * Every label with its value, in order. Written as "Label: value", as a label with its value on the next line, or as
 * a table with the labels across the top. The last two only count for labels that are known.
 */
export function labelled(text: string, known: ReadonlyMap<string, Part> = NONE): Line[] {
  const rows = rowsOf(text),
    out: Line[] = [],
    isKnown = (s: string) => known.has(squash(s)),
    /** "Credit" is a label too, but under "Transaction Type" it is the value. */
    isLabel = (s: string, under: string) =>
      isKnown(s) && !(known.get(squash(under)) === "kind" && direction(s) !== null),
    after = (i: number) => rows.slice(i + 1, i + 6).find((l) => l.text);
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i],
      next = after(i);
    if (row.text.includes("\t")) {
      const heads = cellsOf(row),
        put = (h: Row, v: Row) =>
          out.push({ label: squash(h.text), labelAt: h.at, labelLength: h.text.length, value: v.text, at: v.at });
      // Labels across the top, with one or more rows under them. Two rows are two payments, and both are kept, so the
      // difference is seen and nobody takes the first one for the whole email.
      if (heads.length > 2 && heads.filter((h) => isKnown(h.text)).length > heads.length / 2) {
        let under = 0;
        for (let k = i + 1; k < rows.length; k++) {
          if (!rows[k].text) continue;
          const values = cellsOf(rows[k]);
          if (values.length !== heads.length || values.filter((v) => isKnown(v.text)).length > 1) break;
          heads.forEach((h, n) => put(h, values[n]));
          [i, under] = [k, under + 1];
        }
        if (under) continue;
      }
      // "Account | ****1234 | Amount | ₦5.00": pairs beside each other.
      if (heads.length > 3 && heads.length % 2 === 0 && heads.every((h, n) => n % 2 === 1 || isKnown(h.text))) {
        for (let n = 0; n < heads.length; n += 2) put(heads[n], heads[n + 1]);
        continue;
      }
    }
    const m = split(row.text);
    if (!m) {
      // "Amount" on a line of its own, and "₦5,000.00" under it.
      if (next && row.text.length <= 40 && isKnown(row.text) && !isLabel(next.text, row.text) && !split(next.text))
        out.push({
          label: squash(row.text),
          labelAt: row.at,
          labelLength: row.text.length,
          value: next.text,
          at: next.at,
        });
      continue;
    }
    const own = { text: m[2], at: row.at + m[0].length - m[2].length },
      value = own.text || !next || split(next.text) || isLabel(next.text, m[1]) ? own : next;
    out.push({ label: squash(m[1]), labelAt: row.at, labelLength: m[1].length, value: value.text, at: value.at });
  }
  return out;
}

const DEBIT = /\b(?:debit(?:ed)?|dr|withdrawal|withdrawn|outflow|outgoing)\b/i,
  CREDIT = /\b(?:credit(?:ed)?|cr|deposit(?:ed)?|inflow|incoming)\b/i;
/** Which way the money went, only when the words point one way. */
export function direction(said: string): Direction | null {
  const word = said.trim();
  if (/^(?:d|out|paid out|money out|sent|payment|paid|withdrawals?)$/i.test(word)) return "debit";
  if (/^(?:c|in|paid in|money in|received|receipt|lodgement|deposits?)$/i.test(word)) return "credit";
  const out = DEBIT.test(said),
    into = CREDIT.test(said);
  return out === into ? null : out ? "debit" : "credit";
}
