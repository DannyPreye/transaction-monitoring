import { signed, type Direction, type Kobo } from "./money";
import { addDays, dayOf, daysBetween } from "./time";

/** One posted transaction with the balances worked out around it. */
export type Entry = {
  id: string;
  accountId: string;
  reference: string;
  kind: Direction;
  amount: Kobo;
  at: Date;
  about: string | null;
  party: string | null;
  /** The balance the bank printed in the email, if it did. */ reported: Kobo | null;
  /** Our estimate for this account after the transaction. */ estimate: Kobo;
  /** Our estimate for all of the company's accounts together. */ total: Kobo;
};
export type Posted = Omit<Entry, "estimate" | "total"> & { refOrder: number | null };

/** Time first. In the same minute, the number in the reference decides. */
export const inOrder = (a: Omit<Posted, "accountId">, b: Omit<Posted, "accountId">) =>
  a.at.getTime() - b.at.getTime() ||
  (a.refOrder ?? Infinity) - (b.refOrder ?? Infinity) ||
  (a.reference < b.reference ? -1 : a.reference > b.reference ? 1 : 0);

/** Works out every balance from the opening ones. Nothing here is stored, so a late email corrects everything after it. */
export function runBalances(openings: Record<string, Kobo>, posted: Posted[]): Entry[] {
  const now = { ...openings };
  let total = Object.values(openings).reduce((a, b) => a + b, 0);
  return [...posted].sort(inOrder).map(({ refOrder, ...t }) => {
    void refOrder;
    const change = signed(t.kind, t.amount);
    now[t.accountId] = (now[t.accountId] ?? 0) + change;
    total += change;
    return { ...t, estimate: now[t.accountId], total };
  });
}

export type Totals = { moneyIn: Kobo; moneyOut: Kobo; net: Kobo; countIn: number; countOut: number; count: number };
export function totals(entries: Pick<Entry, "kind" | "amount">[]): Totals {
  let [moneyIn, moneyOut, countIn, countOut] = [0, 0, 0, 0];
  for (const e of entries)
    if (e.kind === "credit") [moneyIn, countIn] = [moneyIn + e.amount, countIn + 1];
    else [moneyOut, countOut] = [moneyOut + e.amount, countOut + 1];
  return { moneyIn, moneyOut, net: moneyIn - moneyOut, countIn, countOut, count: countIn + countOut };
}

export type Day = Totals & { day: string; close: Kobo; low: Kobo };
/** Every calendar day, quiet ones included, with what came in, went out and was left at the end. */
export function byDay(opening: Kobo, openedOn: string, entries: Entry[], until?: string): Day[] {
  const last = until ?? (entries.length ? dayOf(entries.at(-1)!.at) : openedOn),
    first = entries.length && dayOf(entries[0].at) < openedOn ? dayOf(entries[0].at) : openedOn,
    groups = Map.groupBy(entries, (e) => dayOf(e.at));
  let close = opening;
  return daysBetween(first, last).map((day) => {
    const list = groups.get(day) ?? [];
    const low = Math.min(close, ...list.map((e) => e.total));
    close = list.at(-1)?.total ?? close;
    return { day, ...totals(list), close, low };
  });
}

/** Every company's days added together. */
export function allDays(books: { days: Day[] }[]): Day[] {
  const days = new Map<string, Day>();
  for (const b of books)
    for (const d of b.days) {
      const had = days.get(d.day);
      days.set(
        d.day,
        had
          ? {
              ...had,
              moneyIn: had.moneyIn + d.moneyIn,
              moneyOut: had.moneyOut + d.moneyOut,
              net: had.net + d.net,
              count: had.count + d.count,
              countIn: had.countIn + d.countIn,
              countOut: had.countOut + d.countOut,
              close: had.close + d.close,
              low: had.low + d.low,
            }
          : d,
      );
    }
  return [...days.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
}

/** How the bank's own balances compare with ours for one account. */
export type BankCheck = {
  /** Emails that gave a balance. */ given: number;
  agree: number;
  /** The newest balance the bank gave, with our estimate at that moment. */
  latest: { entry: Entry; reported: Kobo; gap: Kobo } | null;
  /** Transactions since then, which the bank has given no balance for. */ since: number;
};
export function bankCheck(entries: Entry[]): BankCheck {
  const given = entries.filter((e) => e.reported !== null),
    last = given.at(-1);
  return {
    given: given.length,
    agree: given.filter((e) => e.reported === e.estimate).length,
    latest: last ? { entry: last, reported: last.reported!, gap: last.reported! - last.estimate } : null,
    since: last ? entries.length - 1 - entries.indexOf(last) : entries.length,
  };
}

/** The part of a list that falls inside the last `n` days, counting the newest day as one. */
export const lastDays = (entries: Entry[], n: number) => {
  if (!entries.length) return entries;
  const from = addDays(dayOf(entries.at(-1)!.at), 1 - n);
  return entries.filter((e) => dayOf(e.at) >= from);
};
