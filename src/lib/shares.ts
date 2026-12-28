import { categoryOf } from "./category";
import type { Entry } from "./ledger";
import type { Direction, Kobo } from "./money";
import { sameWho, who } from "./rules";

export type Share = {
  name: string;
  /** The bank gave a name, not only a purpose. */ named: boolean;
  amount: Kobo;
  count: number;
  percent: number;
  /** Set when it is a category and not a name. */ category?: string;
};
/** Who money went to or came from, the largest first. */
export function shares(entries: Entry[], kind: Direction): Share[] {
  const list = entries.filter((e) => e.kind === kind),
    all = list.reduce((a, e) => a + e.amount, 0);
  return [...Map.groupBy(list, sameWho).values()]
    .map((some) => {
      const amount = some.reduce((a, e) => a + e.amount, 0);
      return {
        name: who(some[0]),
        named: some.some((e) => e.party),
        amount,
        count: some.length,
        percent: (100 * amount) / all,
      };
    })
    .sort((a, b) => b.amount - a.amount || (a.name < b.name ? -1 : 1));
}
/** What money went on or came from by category, the largest first. What is not clear comes last. */
export function categoryShares(entries: Entry[], kind: Direction): Share[] {
  const list = entries.filter((e) => e.kind === kind),
    all = list.reduce((a, e) => a + e.amount, 0);
  return [...Map.groupBy(list, categoryOf)]
    .map(([c, some]) => {
      const amount = some.reduce((a, e) => a + e.amount, 0);
      return {
        name: c.name,
        named: true,
        amount,
        count: some.length,
        percent: (100 * amount) / all,
        category: c.id,
        last: !c.words,
      };
    })
    .sort((a, b) => Number(a.last) - Number(b.last) || b.amount - a.amount)
    .map(({ last, ...s }) => (void last, s));
}
