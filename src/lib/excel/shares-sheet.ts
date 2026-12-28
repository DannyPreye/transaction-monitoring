import type { Direction } from "../money";
import { C, like, lines, longest, masthead, money, S } from "./look";
import { NAME, type Plan } from "./plan";
import { at, fixed, type Cell, type Workbook } from "./write";

/** Inflows on the left and outflows on the right, the largest first, each with its share as a bar. */
export function sharesSheet(book: Workbook, p: Plan, id: "category" | "who") {
  const { F, t, kinds, side, SIDE, where, wide, title, when } = p,
    of = id === "category" ? p.categories : p.partners;
  const nameWidth =
      longest(
        [...of.credit, ...of.debit].map((x) => x.name),
        24,
        42,
      ) + 2,
    block = [nameWidth, 12, wide, 20, 10],
    widths = [2.5, ...kinds.flatMap((_, i) => (i ? [4, ...block] : block)), 2.5];
  // A page has room for some thirty names. A few more are better a little smaller than on a page of their own.
  const onePage = Math.max(...kinds.map((k) => of[k].length)) <= 45;
  book.sheet(
    id === "category" ? NAME.categories : NAME.partners,
    { widths, tab: C.foam, frozen: SIDE - 1, footer: p.subject, onePage },
    (s) => {
      masthead(
        s,
        widths,
        id === "category" ? "Cash flow by category" : "Cash flow by counterparty or purpose",
        `${title}, ${when}`,
      );
      s.skip(9);
      const across = (make: (kind: Direction) => Cell[]) => [
        null,
        ...kinds.flatMap((k, i) => (i ? [null, ...make(k)] : make(k))),
      ];
      s.add(
        across((k) => [{ value: k === "credit" ? "Inflows" : "Outflows", style: S.heading }, null, null, null, null]),
        24,
      );
      s.add(
        across((k) => [
          { value: id === "category" ? "Category" : "Counterparty or purpose", style: S.head },
          { value: "Payments", style: S.headRight },
          { value: k === "credit" ? "Inflows (₦)" : "Outflows (₦)", style: S.headRight },
          { style: S.head },
          { value: "Share", style: S.headRight },
        ]),
        24,
      );
      const most = Math.max(...kinds.map((k) => of[k].length));
      for (let i = 0; i <= most; i++) {
        const n = SIDE + i;
        s.add(
          across((k) => {
            const some = of[k],
              c = (j: number) => at(n, side(k) + j),
              down = (j: number, to = some.length - 1) => `${at(SIDE, side(k) + j)}:${at(SIDE + to, side(k) + j)}`,
              all = k === "credit" ? t.moneyIn : t.moneyOut;
            if (i === some.length)
              return [
                { value: "Total", style: S.sum },
                {
                  value: { formula: `SUM(${down(1)})`, is: k === "credit" ? t.countIn : t.countOut },
                  style: like(S.sumRight, { format: F.count }),
                },
                { value: { formula: `SUM(${down(2)})`, is: money(all) }, style: like(S.sumRight, { format: F.table }) },
                { style: S.sum },
                { value: { formula: `SUM(${down(4)})`, is: 1 }, style: like(S.sumRight, { format: F.share }) },
              ];
            if (i > some.length) return [null, null, null, null, null];
            const x = some[i],
              share = x.amount / all;
            return [
              { value: x.name, style: S.wrap },
              {
                value: { formula: where(id, c(0), x.name, null, k), is: x.count },
                style: like(S.figure, { format: F.count }),
              },
              {
                value: { formula: where(id, c(0), x.name, k), is: money(x.amount) },
                style: like(S.figure, { format: F.table }),
              },
              { value: { formula: c(4), is: share }, style: like(S.figure, { format: F.share }) },
              {
                value: { formula: `${c(2)}/${fixed(side(k) + 2, SIDE + some.length)}`, is: share },
                style: like(S.figure, { format: F.share }),
              },
            ];
          }),
          Math.max(18, ...kinds.map((k) => (of[k][i] ? 5 + 13 * lines(of[k][i].name, nameWidth - 1) : 18))),
        );
      }
      for (const k of kinds)
        s.bar(
          `${at(SIDE, side(k) + 3)}:${at(SIDE + of[k].length - 1, side(k) + 3)}`,
          k === "credit" ? C.water : C.buoy,
        );
      s.repeat = [5, 6];
    },
  );
}
