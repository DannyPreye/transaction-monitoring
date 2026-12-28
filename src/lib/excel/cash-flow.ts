import type { Kobo } from "../money";
import { dayText } from "../time";
import { C, like, masthead, money, S } from "./look";
import { NAME, type Plan } from "./plan";
import { at, serial, type Cell, type Workbook } from "./write";

/** Cash flow by day or by month. Each amount adds up rows of the register, and each balance follows from the one before. */
export function cashFlowSheet(book: Workbook, p: Plan, month: boolean) {
  const { F, t, all, whole, floor, start, first, wide, title, when, timeRows, BALANCE } = p,
    rows = month ? p.months : p.days;
  const balance = like(S.figure, { format: F.balance }),
    low = p.one && whole,
    min = low && floor > 0,
    heads = [
      month ? "Month" : "Day",
      "Transactions",
      "Inflows (₦)",
      "Outflows (₦)",
      "Net cash flow (₦)",
      ...(whole
        ? [...(low ? [`Lowest balance ${month ? "in the month" : "of the day"} (₦)`] : []), "Balance at the end (₦)"]
        : []),
      ...(min ? ["Minimum (₦)"] : []),
    ],
    widths = [2.5, 21, 14, wide + 2, wide + 2, wide + 2, ...heads.slice(5).map(() => wide + 3), 2.5];
  // The brand needs some room even when there are few columns.
  book.sheet(month ? NAME.months : NAME.days, { widths, tab: C.foam, frozen: 5, footer: p.subject }, (s) => {
    masthead(s, widths, month ? "Cash flow by month" : "Cash flow by day", `${title}, ${when}`);
    s.skip(9);
    s.add([null, ...heads.map((h, i): Cell => ({ value: h, style: i ? S.headRight : S.head }))], 34);
    if (whole)
      s.add(
        [
          null,
          { value: `Balance at the start of ${dayText(first)}`, style: like(S.muted, { italic: true }) },
          ...heads
            .slice(1)
            .map((h): Cell =>
              h.startsWith("Balance at the end")
                ? { value: money(start), style: like(balance, { italic: true, color: C.muted }) }
                : { style: S.cell },
            ),
        ],
        18,
      );
    const r = timeRows(rows);
    for (const [i, d] of rows.entries()) {
      const n = r.first + i,
        day = `$B${n}`,
        rule = month ? `${all("date")},">="&${day},${all("date")},"<"&EDATE(${day},1)` : `${all("date")},${day}`,
        red = (amount: Kobo) => (min && amount < floor ? { color: C.risk, bold: true } : {});
      s.add(
        [
          null,
          { value: serial(d.first), style: like(S.cell, { format: month ? F.month : F.weekday }) },
          {
            value: { formula: `COUNTIFS(${rule})`, is: d.count },
            style: like(S.figure, { format: F.count }),
          },
          ...(["credit", "debit"] as const).map((k): Cell => ({
            value: { formula: `SUMIFS(${all(k)},${rule})`, is: money(k === "credit" ? d.moneyIn : d.moneyOut) },
            style: like(S.figure, { format: F.table }),
          })),
          {
            value: { formula: `D${n}-E${n}`, is: money(d.moneyIn - d.moneyOut) },
            style: like(S.figure, { format: F.table }),
          },
          ...(low ? [{ value: money(d.low), style: like(balance, red(d.low)) }] : []),
          ...(whole
            ? [
                {
                  value: { formula: `${at(n - 1, BALANCE.end)}+F${n}`, is: money(d.end) },
                  style: like(balance, red(d.end)),
                },
              ]
            : []),
          ...(min ? [{ value: money(floor), style: like(balance, { color: C.muted }) }] : []),
        ],
        18,
      );
    }
    const sum = (col: string) => `SUM(${col}${r.first}:${col}${r.last})`;
    s.add(
      [
        null,
        { value: "Total", style: S.sum },
        { value: { formula: sum("C"), is: t.count }, style: like(S.sumRight, { format: F.count }) },
        { value: { formula: sum("D"), is: money(t.moneyIn) }, style: like(S.sumRight, { format: F.table }) },
        { value: { formula: sum("E"), is: money(t.moneyOut) }, style: like(S.sumRight, { format: F.table }) },
        {
          value: { formula: `D${r.last + 1}-E${r.last + 1}`, is: money(t.net) },
          style: like(S.sumRight, { format: F.table }),
        },
        ...heads.slice(5).map((): Cell => ({ style: S.sum })),
      ],
      21,
    );
    if (min) {
      s.skip(6);
      s.add([null, { value: "In red: below the company’s minimum liquidity threshold.", style: S.note }], 15);
    }
    s.repeat = [5, 5];
  });
}
