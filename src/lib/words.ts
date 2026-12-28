import type { Books, Severity } from "./rules";
import { count, naira, nairaChange, type Kobo } from "./money";

/** What is left now, going by the newest transaction. */
export const cashNow = (b: Pick<Books, "entries" | "opening">): Kobo => b.entries.at(-1)?.total ?? b.opening;
export const shortName = (name: string) =>
  name.replace(/[\s,]+(?:(?:nig(?:eria)?\.?\s+)?(?:ltd|limited|plc|inc|llc|llp)\.?)\s*$/i, "").trim() || name;
/** A name in the letters that every computer accepts in the name of a file: "Ọlá & Sons" becomes "ola-sons". */
export const slug = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60) || "portfolio";

/** Where a company stands against its minimum, in one or two sentences anyone can follow. */
export function standing(b: Books & { name: string }) {
  const cash = cashNow(b),
    room = cash - b.limits.floor,
    under = b.days.filter((d) => d.low < b.limits.floor).length,
    who = shortName(b.name),
    first = !b.limits.floor
      ? `${who} has an estimated ${naira(cash)}, and no minimum is set`
      : room < 0
        ? `${who} is ${naira(-room)} below its minimum`
        : `${who} is ${naira(room)} above its minimum`;
  if (!b.entries.length || !b.limits.floor) return `${first}.`;
  if (!under) return `${first} and has never fallen below it.`;
  return `${first}. It fell below it at some point on ${under === b.days.length ? "every day" : `${under} of ${count(b.days.length, "day")}`}.`;
}

/**
 * How many more ordinary payments fit before cash reaches the minimum. An ordinary payment is the middle one when they
 * are put in order of size, so a few very large ones do not distort it.
 */
export function room(b: Books) {
  const out = b.entries
      .filter((e) => e.kind === "debit")
      .map((e) => e.amount)
      .sort((x, y) => x - y),
    left = cashNow(b) - b.limits.floor;
  if (out.length < 5 || !b.limits.floor) return null;
  const usual = out[Math.floor(out.length / 2)];
  return { usual, left, payments: left < 0 ? 0 : Math.floor(left / usual) };
}

/** What the newest days added or took away, next to the same number of days before them. */
export function lately(days: Books["days"]) {
  const n = Math.min(3, Math.floor(days.length / 2)),
    net = (list: Books["days"]) => nairaChange(list.reduce((a, d) => a + d.net, 0));
  if (n < 2) return null;
  return `Net cash flow was ${net(days.slice(-n))} over the last ${count(n, "day")}, and ${net(days.slice(-2 * n, -n))} over the ${count(n, "day")} before.`;
}

/** The moment the figures run up to: the newest transaction, not the clock on the wall. */
export const latest = (books: Pick<Books, "entries">[]) =>
  books.reduce<Date | null>((a, b) => {
    const at = b.entries.at(-1)?.at;
    return at && (!a || at > a) ? at : a;
  }, null);

/** What a person reads for how serious an alert is. */
export const LEVEL: Record<Severity, string> = { watch: "Watch", high: "High", critical: "Urgent" };
/** What an alert's status is called, everywhere. */
export const STATUS = { open: "Open", looking: "Under review", resolved: "Resolved" } as const;
