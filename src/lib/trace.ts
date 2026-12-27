import { LABELS, type Part } from "./banks/labels";
import { squash } from "./banks/lines";
import { linesOf } from "./banks/loose";
import { insideForward, readable } from "./mail";

export type Field = "account" | "kind" | "amount" | "time" | "about" | "reference" | "balance" | "status";
export type Mark = { field: Field; start: number; end: number };

/**
 * Where in an email each value came from. It uses the same labels as the reader itself, so what is marked on the page
 * is what was read.
 */
export function traceOf(email: { html: boolean; body: string; row?: number | null }): { text: string; marks: Mark[] } {
  const text = readable(email),
    inside = email.row != null ? null : insideForward(text);
  // A forwarded email starts with lines such as "Date:" that are not the bank's. Look only at what comes after them.
  const first = inside?.text.split("\n").find((l) => l.trim()) ?? "",
    skip = inside ? Math.max(0, text.lastIndexOf(first)) : 0,
    lines = linesOf(text.slice(skip)),
    marks: Mark[] = [];
  const mark = (field: Field, part: Part) => {
    const names = new Set(LABELS[part].map(squash)),
      l = lines.find((x) => names.has(x.label));
    if (l?.value) marks.push({ field, start: skip + l.at, end: skip + l.at + (l.length ?? l.value.length) });
    return l;
  };
  for (const field of ["account", "kind", "amount", "time", "about", "reference", "balance", "status"] as const)
    mark(field, field);
  // Where the amount's label says which way the money went, the label is part of what was read.
  for (const part of ["moneyIn", "moneyOut"] as const) {
    const l = mark("amount", part);
    if (l) marks.push({ field: "kind", start: skip + l.labelAt, end: skip + l.labelAt + l.labelLength });
  }
  return { text, marks: marks.sort((a, b) => a.start - b.start) };
}
