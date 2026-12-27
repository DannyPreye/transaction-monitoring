import { BANKS } from "./banks";
import { labelled, under } from "./banks/read";
import { insideForward, isFrom, readable, type Email } from "./mail";

export type Field = "account" | "kind" | "amount" | "time" | "about" | "reference" | "balance" | "status";
export type Mark = { field: Field; start: number; end: number };

/**
 * Where in an email each value came from. It uses the same labels as the reader itself, so what is marked on the page
 * is what was read.
 */
export function traceOf(email: Pick<Email, "from" | "html" | "body">): { text: string; marks: Mark[] } {
  const text = readable(email),
    inside = insideForward(text),
    from = inside?.from ?? email.from,
    labels = BANKS.find((b) => b.domains.some((d) => isFrom(from, d)))?.labels;
  if (!labels) return { text, marks: [] };
  // A forwarded email starts with lines such as "Date:" that are not the bank's. Look only at what comes after them.
  const first = inside?.text.split("\n").find((l) => l.trim()) ?? "",
    skip = inside ? Math.max(0, text.lastIndexOf(first)) : 0,
    lines = labelled(text.slice(skip)),
    marks: Mark[] = [];
  const mark = (field: Field, names: string[] | undefined) => {
    const l = under(lines, names)[0];
    if (l?.value) marks.push({ field, start: skip + l.at, end: skip + l.at + l.value.length });
    return l;
  };
  mark("account", labels.account);
  mark("kind", labels.kind);
  mark("amount", labels.amount);
  // For banks whose amount label says which way the money went, the label is part of what was read.
  for (const names of [labels.moneyIn, labels.moneyOut]) {
    const l = mark("amount", names);
    if (l) marks.push({ field: "kind", start: skip + l.labelAt, end: skip + l.labelAt + l.labelLength });
  }
  mark("time", labels.time);
  mark("about", labels.about);
  mark("reference", labels.reference);
  mark("balance", labels.balance);
  mark("status", labels.status);
  return { text, marks: marks.sort((a, b) => a.start - b.start) };
}
