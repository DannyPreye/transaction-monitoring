import type { Direction } from "../money";

export const squash = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, "")
    .replace(/\s+/g, " ")
    .trim();

export type Line = {
  label: string;
  /** Where the label itself is in the text. */ labelAt: number;
  labelLength: number;
  value: string;
  /** Where the value is in the text. */ at: number;
  /** How much of the text it covers, when that is not the length of the value. */ length?: number;
};
/** "Label: value" lines, in order, and where each one is. A label with nothing after it takes the next line. */
export function labelled(text: string): Line[] {
  const split = (l: string) => /^([^:\t]{1,40}?)\s*[:\t]\s*(.*)$/.exec(l),
    lines: { text: string; at: number }[] = [],
    out: Line[] = [];
  let at = 0;
  for (const raw of text.split("\n")) {
    const lead = /^[>\s*•·|-]+/.exec(raw)?.[0].length ?? 0;
    lines.push({ text: raw.slice(lead).trimEnd(), at: at + lead });
    at += raw.length + 1;
  }
  lines.forEach((line, i) => {
    const m = split(line.text);
    if (!m) return;
    const own = { text: m[2], at: line.at + m[0].length - m[2].length },
      next = lines.slice(i + 1).find((l) => l.text),
      value = own.text || !next || split(next.text) ? own : next;
    out.push({ label: squash(m[1]), labelAt: line.at, labelLength: m[1].length, value: value.text, at: value.at });
  });
  return out;
}
/** Finds the lines that carry one of these labels. */
export const under = (lines: Line[], names: string[] | undefined) => {
  const want = new Set((names ?? []).map(squash));
  return lines.filter((l) => want.has(l.label));
};

const DEBIT = /\b(?:debit(?:ed)?|dr|withdrawal|withdrawn)\b/i,
  CREDIT = /\b(?:credit(?:ed)?|cr|deposit(?:ed)?)\b/i;
/** Which way the money went, only when the words point one way. */
export function direction(said: string): Direction | null {
  const out = DEBIT.test(said),
    into = CREDIT.test(said);
  return out === into ? null : out ? "debit" : "credit";
}
