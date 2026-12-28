import { C, like, lines, masthead, money, S } from "./look";
import { NAME, type Plan } from "./plan";
import { at, type Cell, type Style, type Workbook } from "./write";

/** Every transaction, with totals that follow the filter buttons. */
export function registerSheet(book: Workbook, p: Plan) {
  const { columns, list, t, F, HEAD, TOP, END, column, title, when, filters } = p;
  const widths = [2.5, ...columns.map((c) => c.width), 2.5];
  book.sheet(NAME.all, { widths, tab: C.water, frozen: HEAD, footer: p.subject }, (s) => {
    masthead(s, widths, NAME.all, `${title}, ${when}${filters.length ? `. ${filters.join(". ")}` : ""}`);
    // The totals follow the filter buttons, so they stand above the rows, where they stay in sight.
    const own = (id: string) => `${at(TOP, column(id))}:${at(END, column(id))}`,
      shown: Style = { bold: true, fill: C.pale, align: "left", indent: 1 },
      shownRight: Style = { bold: true, fill: C.pale, align: "right" },
      totalCells: Record<string, Cell> = {
        date: {
          value: {
            formula: `TEXT(SUBTOTAL(103,${own("date")}),"#,##0")&" shown"`,
            is: `${list.length.toLocaleString("en-US")} shown`,
          },
          style: shown,
        },
        type: { value: "Total", style: shownRight },
        credit: {
          value: { formula: `SUBTOTAL(109,${own("credit")})`, is: money(t.moneyIn) },
          style: like(shownRight, { format: F.table }),
        },
        debit: {
          value: { formula: `SUBTOTAL(109,${own("debit")})`, is: money(t.moneyOut) },
          style: like(shownRight, { format: F.table }),
        },
        estimate: {
          value: { formula: `${at(4, column("credit"))}-${at(4, column("debit"))}`, is: money(t.net) },
          style: like(shownRight, { format: F.net }),
        },
      };
    s.add([null, ...columns.map((c) => totalCells[c.id] ?? { style: shown })], 22);
    s.merge(4, 2, 4);
    s.add(
      // Room at the right for the filter buttons.
      [
        null,
        ...columns.map((c): Cell => ({ value: c.title, style: c.right ? like(S.headRight, { indent: 2 }) : S.head })),
      ],
      34,
    );
    for (const l of list) {
      const tall = Math.max(1, ...columns.map((c) => (c.long ? lines(c.long(l), c.width - 1) : 1)));
      s.add([null, ...columns.map((c) => c.cell(l))], tall > 1 ? 5 + 13 * tall : 18);
    }
    s.table = {
      name: "Transactions",
      ref: `${at(HEAD, 2)}:${at(END, columns.length + 1)}`,
      columns: columns.map((c) => c.title),
    };
    s.repeat = [HEAD, HEAD];
    s.namesIn(own("reference"));
  });
}
