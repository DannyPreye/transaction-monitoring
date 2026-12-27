import type { Entry } from "./ledger";
import type { Direction, Kobo } from "./money";
import { who } from "./rules";

export type Share = {
  name: string;
  /** The bank gave a name, not only a purpose. */ named: boolean;
  amount: Kobo;
  count: number;
  percent: number;
};
/** Who money went to or came from, the largest first. */
export function shares(entries: Entry[], kind: Direction): Share[] {
  const list = entries.filter((e) => e.kind === kind),
    all = list.reduce((a, e) => a + e.amount, 0);
  return [...Map.groupBy(list, who)]
    .map(([name, some]) => {
      const amount = some.reduce((a, e) => a + e.amount, 0);
      return { name, named: some.some((e) => e.party), amount, count: some.length, percent: (100 * amount) / all };
    })
    .sort((a, b) => b.amount - a.amount || (a.name < b.name ? -1 : 1));
}
