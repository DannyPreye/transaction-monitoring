import type { Day } from "./ledger";
import type { Kobo } from "./money";
import { addDays, dayShort, startOf } from "./time";

/** Round steps for an axis: 1, 2, 2.5 or 5 followed by zeros. */
export function step(range: number, about = 4) {
  const rough = range / about,
    ten = 10 ** Math.floor(Math.log10(rough || 1));
  return ([1, 2, 2.5, 5, 10].find((n) => n * ten >= rough) ?? 10) * ten;
}
export function axis(low: Kobo, high: Kobo, about = 4) {
  const by = step(Math.max(high - low, 100), about),
    from = Math.floor(low / by) * by,
    to = Math.ceil(high / by) * by,
    marks: number[] = [];
  for (let v = from; v <= to + by / 2; v += by) marks.push(v);
  return { from, to, marks };
}

/** One block on the time scale: a day, or a week once there are too many days to draw. */
export type Block = { first: string; last: string; label: string; moneyIn: Kobo; moneyOut: Kobo; count: number };
export function blocks(days: Day[]): Block[] {
  const size = days.length <= 45 ? 1 : days.length <= 300 ? 7 : 30,
    out: Block[] = [];
  for (let i = 0; i < days.length; i += size) {
    const some = days.slice(i, i + size),
      first = some[0].day,
      month = first.slice(0, 7) !== out.at(-1)?.first.slice(0, 7);
    out.push({
      first,
      last: some.at(-1)!.day,
      label: month || size > 1 ? dayShort(first) : String(Number(first.slice(8))),
      moneyIn: some.reduce((a, d) => a + d.moneyIn, 0),
      moneyOut: some.reduce((a, d) => a + d.moneyOut, 0),
      count: some.reduce((a, d) => a + d.count, 0),
    });
  }
  return out;
}
export const edges = (days: Day[]) => ({
  from: startOf(days[0].day).getTime(),
  to: startOf(addDays(days.at(-1)!.day, 1)).getTime(),
});
