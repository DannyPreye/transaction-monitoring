import { orderOf, type Parts, type Whole } from "./banks/read";
import { signed, type Kobo } from "./money";
import { dayOf } from "./time";

/**
 * What an account must have held before its first email, going by the first balance the bank printed. It is worked
 * out, never known, so it only fills in a form. `fits` says how many of the bank's balances agree with it.
 */
export type Opening = { opening: Kobo; day: string; after: string; fits: number; given: number };
export function openingFrom(all: Parts[]): Opening | null {
  const once = new Map<string, Whole>();
  for (const p of all)
    if (p.reference && p.occurredAt && p.kind && p.amount !== null) {
      const had = once.get(p.reference);
      if (!had || (had.balance === null && p.balance !== null)) once.set(p.reference, p as Whole);
    }
  const list = [...once.values()].sort(
      (a, b) =>
        a.occurredAt.getTime() - b.occurredAt.getTime() ||
        (orderOf(a.reference) ?? 0) - (orderOf(b.reference) ?? 0) ||
        (a.reference < b.reference ? -1 : 1),
    ),
    at = list.findIndex((p) => p.balance !== null);
  if (at < 0) return null;
  const opening = list.slice(0, at + 1).reduce((left, p) => left - signed(p.kind, p.amount), list[at].balance!);
  let now = opening,
    fits = 0,
    given = 0;
  for (const p of list) {
    now += signed(p.kind, p.amount);
    if (p.balance === null) continue;
    given++;
    if (p.balance === now) fits++;
  }
  return { opening, day: dayOf(list[0].occurredAt), after: list[at].reference, fits, given };
}
