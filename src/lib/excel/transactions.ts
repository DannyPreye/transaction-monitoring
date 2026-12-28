import type { CompanyBooks } from "@/server/books";
import type { Filters } from "../address";
import { bankName } from "../banks";
import { categoryById, categoryOf } from "../category";
import { fits } from "../filters";
import { totals, type Entry } from "../ledger";
import { count, naira, type Direction, type Kobo } from "../money";
import { period } from "../report";
import { isLarge, typeName, who } from "../rules";
import { categoryShares, shares, type Share } from "../shares";
import { dayOf, daysBetween, dayText, forInput, moment, timeless } from "../time";
import { slug } from "../words";
import { C, hair, like, lines, longest, masthead, money, odd, S, scale, sheet } from "./look";
import {
  at,
  fixed,
  quoted,
  serial,
  Workbook,
  type Cell,
  type Chart,
  type Sheet,
  type Style,
  type Value,
} from "./write";

/** Everything the workbook is made from. The filters are those of the Transactions page. */
export type Given = {
  institution: string;
  /** Who asked for it. */ by: string;
  at: Date;
  /** Where the app is, for the links back to each transaction. */ home: string;
  /** The companies this person may see. */ books: CompanyBooks[];
  filters: Filters;
  /** Notifications that nobody has reviewed yet. */ held: number;
};
type Line = { b: CompanyBooks; e: Entry };

const NAME = {
    all: "Transactions",
    days: "By day",
    months: "By month",
    categories: "By category",
  } as const,
  PARTNERS = "By counterparty",
  ABOUT = "About this file";

/** A stretch of time that has one row: a day or a month. */
type Stretch = { first: string; moneyIn: Kobo; moneyOut: Kobo; count: number; end: Kobo; low: Kobo };

/** The transactions of the Transactions page as a workbook, narrowed down in the same way. */
export function transactionsBook(x: Given): { bytes: Uint8Array; name: string } {
  const f = x.filters,
    scope = x.books.filter((b) => !f.company || b.id === f.company),
    list: Line[] = scope
      .flatMap((b) => b.entries.filter((e) => fits(f, b.id, e)).map((e) => ({ b, e })))
      .sort((p, q) => p.e.at.getTime() - q.e.at.getTime()),
    title = scope.length === 1 ? scope[0].name : `${x.institution} portfolio`,
    first = list.length ? dayOf(list[0].e.at) : null,
    last = list.length ? dayOf(list.at(-1)!.e.at) : null,
    when = first && last ? period(first, last) : "No transactions",
    entries = list.map((l) => l.e),
    t = totals(entries),
    // Naira without kobo is easier to read, so kobo are shown only when some amount has them.
    figures = entries.some((e) => e.amount % 100 || e.estimate % 100 || (e.reported ?? 0) % 100) ? "#,##0.00" : "#,##0",
    F = {
      /** In a table: nothing is a dash. "_O" leaves room at the right as wide as that letter. */
      table: `${figures}_O;"−"${figures}_O;"–"_O`,
      balance: `${figures}_O;"−"${figures}_O;0_O`,
      naira: `"₦"${figures};"−₦"${figures};"₦0"`,
      change: `"+₦"${figures};"−₦"${figures};"₦0"`,
      net: `"Net "${figures}_O;"Net −"${figures}_O;"Net 0"_O`,
      share: "0.0%_O",
      count: '#,##0_O;#,##0_O;"–"_O',
      day: "d mmm yyyy",
      weekday: "ddd d mmm yyyy",
      month: "mmmm yyyy",
    },
    book = new Workbook(
      {
        title: `${title}: transactions, ${when}`,
        subject: "Transactions read from bank notifications",
        by: `${x.by}, ${x.institution}`,
        at: x.at,
      },
      { stripe: C.stripe },
    ),
    footer = `${title}: transactions, ${when}`,
    filters = filtersSaid(f, scope),
    name = `${slug(title)}-transactions${last ? `-${last}` : ""}.xlsx`;

  if (!list.length) {
    book.sheet("Transactions", { widths: [2.5, 90, 20, 2.5], tab: C.water, footer }, (s) => {
      masthead(s, [2.5, 90, 20, 2.5], "Transactions", title);
      s.skip(14);
      s.add([null, { value: "No transactions fit these filters.", style: S.heading }], 22);
      for (const said of filters) s.add([null, { value: said, style: S.note }], 16);
    });
    return { bytes: book.finish(), name };
  }

  /* Balances hold for a whole day only when no transaction of it is left out. */
  const whole = !(f.account || f.type || f.category || f.q),
    one = scope.length === 1 ? scope[0] : null,
    floor = one && whole ? one.limits.floor : 0,
    before = (b: CompanyBooks) => b.entries.findLast((e) => dayOf(e.at) < first!)?.total ?? b.opening,
    start = scope.reduce((a, b) => a + before(b), 0),
    several = new Set(list.map((l) => l.b.id)).size > 1,
    shared = scope.some((b) => b.accounts.length > 1);

  /* The register. Its place is worked out first, because every other sheet has formulas that point to it. */
  const accounts = new Map(
      scope.flatMap((b) => b.accounts.map((a) => [a.id, `${bankName(a.bank)} ••${a.last4}`] as const)),
    ),
    under = (l: Line) => l.b.limits.floor > 0 && l.e.total < l.b.limits.floor,
    text = (e: Entry) => named(who(e)),
    amountWidth = longest(
      [t.moneyIn, t.moneyOut, ...entries.flatMap((e) => [e.estimate, e.total, e.reported ?? 0])].map((n) =>
        figures.includes(".") ? `${naira(Math.trunc(n / 100) * 100)}.00` : naira(n),
      ),
      13,
      28,
    ),
    wide = amountWidth + 2.5,
    columns: {
      id: string;
      title: string;
      width: number;
      right?: boolean;
      cell: (l: Line) => Cell;
      long?: (l: Line) => string;
    }[] = [
      {
        id: "date",
        title: "Date",
        width: 14,
        cell: ({ e }) => ({ value: serial(dayOf(e.at)), style: like(S.cell, { format: F.day }) }),
      },
      {
        id: "time",
        title: "Time (WAT)",
        width: 12,
        cell: ({ e }) => {
          const [h, m] = forInput(e.at).slice(11).split(":").map(Number);
          // A day without a time is told as such, not as midnight.
          return timeless(e.at)
            ? { style: S.cell }
            : { value: (h * 60 + m) / 1440, style: like(S.muted, { format: "hh:mm" }) };
        },
      },
      {
        id: "company",
        title: "Company",
        width:
          longest(
            list.map((l) => l.b.name),
            14,
            30,
          ) + 2,
        cell: ({ b }) => ({ value: b.name, style: S.wrap }),
        long: ({ b }) => b.name,
      },
      {
        id: "account",
        title: "Account",
        width: longest(accounts.values(), 12, 26) + 2,
        cell: ({ e }) => ({ value: accounts.get(e.accountId) ?? "", style: S.wrap }),
        long: ({ e }) => accounts.get(e.accountId) ?? "",
      },
      {
        id: "reference",
        title: "Reference",
        width:
          longest(
            entries.map((e) => e.reference),
            11,
            32,
          ) + 3,
        cell: ({ e }) => ({ value: linked(`${x.home}/transactions/${e.id}`, e.reference), style: S.link }),
      },
      {
        id: "about",
        title: "Description",
        width:
          longest(
            entries.map((e) => e.about ?? ""),
            20,
            42,
          ) + 2,
        cell: ({ e }) => ({ value: e.about, style: S.wrap }),
        long: ({ e }) => e.about ?? "",
      },
      {
        id: "who",
        title: "Counterparty or purpose",
        width: longest(entries.map(text), 18, 32) + 2,
        cell: ({ e }) => ({ value: text(e), style: S.wrap }),
        long: ({ e }) => text(e),
      },
      {
        id: "category",
        title: "Category",
        width:
          longest(
            entries.map((e) => categoryOf(e).name),
            12,
            26,
          ) + 2,
        cell: ({ e }) => ({ value: categoryOf(e).name, style: S.cell }),
      },
      { id: "type", title: "Type", width: 9, cell: ({ e }) => ({ value: typeName(e.kind), style: S.cell }) },
      ...(["credit", "debit"] as const).map((kind) => ({
        id: kind,
        title: kind === "credit" ? "Inflow (₦)" : "Outflow (₦)",
        width: wide,
        right: true,
        cell: ({ e }: Line): Cell =>
          e.kind === kind
            ? { value: money(e.amount), style: like(S.figure, { format: F.table }) }
            : { style: like(S.figure, { format: F.table }) },
      })),
      {
        id: "estimate",
        title: shared ? "Estimated account balance (₦)" : "Estimated balance (₦)",
        width: wide + 1,
        right: true,
        cell: (l) => ({
          value: money(l.e.estimate),
          style: like(S.figure, { format: F.balance, ...(!shared && under(l) && { color: C.risk, bold: true }) }),
        }),
      },
      ...(shared
        ? [
            {
              id: "total",
              title: "Estimated company balance (₦)",
              width: wide + 1,
              right: true,
              cell: (l: Line): Cell => ({
                value: money(l.e.total),
                style: like(S.figure, { format: F.balance, ...(under(l) && { color: C.risk, bold: true }) }),
              }),
            },
          ]
        : []),
      {
        id: "reported",
        title: "Bank-reported balance (₦)",
        width: wide + 1,
        right: true,
        cell: ({ e }) => ({
          value: e.reported === null ? null : money(e.reported),
          style: like(S.figure, { format: F.balance }),
        }),
      },
      {
        id: "check",
        title: "Bank check",
        width: 13,
        cell: ({ e }) =>
          e.reported === null
            ? { style: S.cell }
            : e.reported === e.estimate
              ? { value: "Match", style: like(S.cell, { color: C.good }) }
              : { value: "Differs", style: like(S.cell, { color: C.risk, bold: true }) },
      },
    ],
    HEAD = 5,
    TOP = HEAD + 1,
    END = HEAD + list.length,
    column = (id: string) => columns.findIndex((c) => c.id === id) + 2,
    /** One column of the register, for a formula. */
    all = (id: string) => `${sheet(NAME.all)}${fixed(column(id), TOP, END)}`,
    /** Adds up, or counts, the rows of the register where a column has a certain value. */
    where = (id: string, cell: string, value: string, sum: Direction | null, also?: Direction) => {
      const type = also && quoted(typeName(also));
      // The quick functions take "*" and numbers in a name for something else. This one does not.
      if (odd(value))
        return `SUMPRODUCT((${all(id)}=${cell})*${sum ? all(sum) : type ? `(${all("type")}=${type})` : "1"})`;
      return sum
        ? `SUMIFS(${all(sum)},${all(id)},${cell})`
        : `COUNTIFS(${all(id)},${cell}${type ? `,${all("type")},${type}` : ""})`;
    };

  /* Days and months. */
  const each = Map.groupBy(entries, (e) => dayOf(e.at)),
    low = new Map(one ? one.days.map((d) => [d.day, d.low]) : []),
    days: Stretch[] = [];
  for (const [i, day] of daysBetween(first!, last!).entries()) {
    const d = totals(each.get(day) ?? []),
      end = (i ? days[i - 1].end : start) + d.net;
    days.push({ first: day, moneyIn: d.moneyIn, moneyOut: d.moneyOut, count: d.count, end, low: low.get(day) ?? end });
  }
  const months = [...Map.groupBy(days, (d) => d.first.slice(0, 7)).values()].map((some): Stretch => ({
      first: `${some[0].first.slice(0, 7)}-01`,
      moneyIn: some.reduce((a, d) => a + d.moneyIn, 0),
      moneyOut: some.reduce((a, d) => a + d.moneyOut, 0),
      count: some.reduce((a, d) => a + d.count, 0),
      end: some.at(-1)!.end,
      low: Math.min(...some.map((d) => d.low)),
    })),
    // Three years of days is where a list of days stops helping.
    byDay = days.length <= 1100,
    byMonth = months.length > 1,
    /** What the charts and the key figures use. */
    time =
      byDay && days.length <= 62
        ? { name: NAME.days, rows: days }
        : byMonth
          ? { name: NAME.months, rows: months }
          : { name: NAME.days, rows: days },
    exact = byDay ? { name: NAME.days, rows: days } : { name: NAME.months, rows: months },
    /** The columns of those sheets that have balances, in order. */
    BALANCE = { low: 7, end: one ? 8 : 7, floor: 9 },
    timeRows = (rows: Stretch[]) => ({ first: 6 + (whole ? 1 : 0), last: 5 + (whole ? 1 : 0) + rows.length }),
    inTime = (sheetName: string, rows: Stretch[], col: number) => {
      const r = timeRows(rows);
      return `${sheet(sheetName)}${fixed(col, r.first, r.last)}`;
    };

  /* Who and what. */
  const biggest = (kind: Direction) =>
    list.filter((l) => l.e.kind === kind).reduce<Line | null>((a, l) => (!a || l.e.amount > a.e.amount ? l : a), null);
  const partners = { credit: sharesNamed(entries, "credit"), debit: sharesNamed(entries, "debit") },
    categories = { credit: categoryShares(entries, "credit"), debit: categoryShares(entries, "debit") },
    kinds = (["credit", "debit"] as const).filter((k) => partners[k].length),
    SIDE = 7,
    /** The first column of the block for inflows or outflows. */
    side = (kind: Direction) => (kinds.indexOf(kind) ? 8 : 2);

  summary();
  register();
  if (byDay) timeSheet(NAME.days, days, false);
  if (byMonth) timeSheet(NAME.months, months, true);
  sides(NAME.categories, "Category", categories, "category");
  sides(PARTNERS, "Counterparty or purpose", partners, "who");
  about();
  return { bytes: book.finish(), name };

  function register() {
    const widths = [2.5, ...columns.map((c) => c.width), 2.5];
    book.sheet(NAME.all, { widths, tab: C.water, frozen: HEAD, footer }, (s) => {
      masthead(s, widths, "Transactions", `${title}, ${when}${filters.length ? `. ${filters.join(". ")}` : ""}`);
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

  /** Cash flow by day or by month. Each amount adds up rows of the register, and each balance follows from the one before. */
  function timeSheet(sheetName: string, rows: Stretch[], month: boolean) {
    const balance = like(S.figure, { format: F.balance }),
      low = one && whole,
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
    book.sheet(sheetName, { widths, tab: C.foam, frozen: 5, footer }, (s) => {
      masthead(s, widths, month ? "Cash flow by month" : "Cash flow by day", `${title}, ${when}`);
      s.skip(9);
      s.add([null, ...heads.map((h, i): Cell => ({ value: h, style: i ? S.headRight : S.head }))], 34);
      if (whole)
        s.add(
          [
            null,
            { value: `Balance at the start of ${dayText(first!)}`, style: like(S.muted, { italic: true }) },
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

  /** Inflows on the left and outflows on the right, the largest first, each with its share as a bar. */
  function sides(sheetName: string, what: string, of: Record<Direction, Share[]>, id: "category" | "who") {
    const nameWidth =
        longest(
          [...of.credit, ...of.debit].map((p) => p.name),
          24,
          42,
        ) + 2,
      block = [nameWidth, 12, wide, 20, 10],
      widths = [2.5, ...kinds.flatMap((_, i) => (i ? [4, ...block] : block)), 2.5];
    book.sheet(sheetName, { widths, tab: C.foam, frozen: SIDE - 1, footer }, (s) => {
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
          { value: what, style: S.head },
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
            const p = some[i],
              share = p.amount / all;
            return [
              { value: p.name, style: S.wrap },
              {
                value: { formula: where(id, c(0), p.name, null, k), is: p.count },
                style: like(S.figure, { format: F.count }),
              },
              {
                value: { formula: where(id, c(0), p.name, k), is: money(p.amount) },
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
    });
  }

  function summary() {
    const widths = [2.5, 17, 17, 1.5, 17, 17, 1.5, 17, 17, 1.5, 17, 17, 2.5],
      FULL = 12;
    book.sheet("Summary", { widths, tab: C.deep, footer, onePage: true }, (s) => {
      masthead(
        s,
        widths,
        title,
        `Transactions, ${when}${filters.length ? `. ${filters.join(". ")}` : ""}`,
        x.institution,
      );
      s.skip(12);
      tiles(s, keyFigures());
      s.skip(16);
      charts(s);
      if (several) {
        s.skip(16);
        companies(s);
      }
      s.skip(16);
      largest(s);
      s.skip(16);
      findings(s);
      s.skip(10);
      s.add(
        [
          null,
          {
            value: `Prepared ${moment(x.at)} by ${x.by}. Totals are formulas over the Transactions sheet. “${ABOUT}” says how each figure is worked out.`,
            style: S.note,
          },
        ],
        15,
      );
    });

    type Tile = { label: string; value: Value; format?: string; note: Value; risk?: boolean; edge: string };
    /** Eight figures that a person needs before anything else. */
    function keyFigures(): Tile[] {
      const n = (range: string, one: string, many: string, is: number): Value => ({
          formula: `TEXT(COUNT(${range}),"#,##0")&IF(COUNT(${range})=1," ${one}"," ${many}")`,
          is: count(is, one, many),
        }),
        top = (kind: Direction): Tile => {
          const l = biggest(kind),
            label = kind === "credit" ? "Largest inflow" : "Largest outflow";
          return {
            label,
            value: l ? { formula: `MAX(${all(kind)})`, is: money(l.e.amount) } : "None",
            format: F.naira,
            note: l ? `${text(l.e)}, ${dayText(dayOf(l.e.at))}` : "in this file",
            edge: kind === "credit" ? C.water : C.buoy,
          };
        },
        given = entries.filter((e) => e.reported !== null),
        agree = given.filter((e) => e.reported === e.estimate).length,
        flows: Tile[] = [
          {
            label: "Total inflows",
            value: { formula: `SUM(${all("credit")})`, is: money(t.moneyIn) },
            format: F.naira,
            note: n(all("credit"), "credit", "credits", t.countIn),
            edge: C.water,
          },
          {
            label: "Total outflows",
            value: { formula: `SUM(${all("debit")})`, is: money(t.moneyOut) },
            format: F.naira,
            note: n(all("debit"), "debit", "debits", t.countOut),
            edge: C.buoy,
          },
          {
            label: "Net cash flow",
            value: { formula: `SUM(${all("credit")})-SUM(${all("debit")})`, is: money(t.net) },
            format: F.change,
            note: n(all("date"), "transaction", "transactions", t.count),
            edge: C.deep,
          },
        ],
        bank: Tile = {
          label: "Bank-reported balances",
          value: given.length
            ? {
                formula: `TEXT(COUNTIF(${all("check")},"Match"),"#,##0")&" of "&TEXT(COUNT(${all("reported")}),"#,##0")`,
                is: `${agree.toLocaleString("en-US")} of ${given.length.toLocaleString("en-US")}`,
              }
            : "None",
          note: given.length ? "match the estimate" : "given by the bank",
          risk: agree < given.length,
          edge: C.deep,
        };
      if (!whole)
        return [
          ...flows,
          {
            label: "Days with transactions",
            value: `${each.size.toLocaleString("en-US")} of ${days.length.toLocaleString("en-US")}`,
            note: when,
            edge: C.deep,
          },
          top("credit"),
          top("debit"),
          {
            label: "Counterparties or purposes",
            value: new Set(entries.map((e) => text(e).toLowerCase())).size,
            format: "#,##0",
            note: "in these transactions",
            edge: C.deep,
          },
          bank,
        ];
      const r = timeRows(exact.rows),
        end = exact.rows.at(-1)!.end,
        balance: Tile = {
          label: "Estimated balance",
          value: { formula: `${sheet(exact.name)}${fixed(BALANCE.end, r.last)}`, is: money(end) },
          format: F.naira,
          note: moment(list.at(-1)!.e.at),
          risk: floor > 0 && end < floor,
          edge: C.deep,
        };
      if (!one) {
        const short = scope.filter(
          (b) => (b.entries.findLast((e) => dayOf(e.at) <= last!)?.total ?? b.opening) < b.limits.floor,
        );
        return [
          ...flows,
          balance,
          top("credit"),
          top("debit"),
          {
            label: "Below their minimum",
            value: `${short.length} of ${scope.length}`,
            note: `companies, on ${dayText(last!)}`,
            risk: short.length > 0,
            edge: C.deep,
          },
          bank,
        ];
      }
      const least = exact.rows.reduce((a, d) => (d.low < a.low ? d : a)),
        range = inTime(exact.name, exact.rows, BALANCE.low),
        when_ = list.find((l) => l.e.total === least.low),
        bad = days.filter((d) => d.low < floor).length;
      return [
        ...flows,
        balance,
        {
          label: "Lowest estimated balance",
          value: { formula: `MIN(${range})`, is: money(least.low) },
          format: F.naira,
          note: when_ ? moment(when_.e.at) : "at the start",
          risk: floor > 0 && least.low < floor,
          edge: C.deep,
        },
        {
          label: "Days below the minimum",
          value: !floor
            ? "Not set"
            : byDay
              ? {
                  formula: `COUNTIF(${range},"<"&${sheet(NAME.days)}${fixed(BALANCE.floor, r.first)})&" of "&ROWS(${range})`,
                  is: `${bad} of ${days.length}`,
                }
              : `${bad.toLocaleString("en-US")} of ${days.length.toLocaleString("en-US")}`,
          note: floor ? `Minimum ${naira(floor)}` : "No minimum is set",
          risk: bad > 0,
          edge: C.deep,
        },
        top("debit"),
        bank,
      ];
    }
    /** Two rows of four, each with a coloured edge at the left. */
    function tiles(s: Sheet, list: Tile[]) {
      for (const [i, four] of [list.slice(0, 4), list.slice(4)].entries()) {
        if (i) s.skip(8);
        const row = (make: (tile: Tile) => { value: Value; style: Style }, height: number) => {
          const n = s.add(
            [
              null,
              ...four.flatMap((tile, j): Cell[] => {
                const { value, style } = make(tile),
                  own = like(style, {
                    fill: C.pale,
                    indent: 1,
                    align: "left",
                    line: { left: { style: "thick", color: tile.risk ? C.risk : tile.edge } },
                  });
                return [...(j ? [null] : []), { value, style: own }, { style: { fill: C.pale } }];
              }),
            ],
            height,
          );
          for (const j of four.keys()) s.merge(n, 2 + 3 * j, 3 + 3 * j);
        };
        row((x) => ({ value: x.label, style: { color: C.muted, middle: false } }), 21);
        row(
          (x) => ({
            value: x.value,
            style: { bold: true, size: 17, format: x.format, ...(x.risk && { color: C.risk }) },
          }),
          27,
        );
        row((x) => ({ value: x.note, style: { color: C.muted, size: 9, top: true } }), 20);
      }
    }
    function charts(s: Sheet) {
      const unit = time.name === NAME.months ? "month" : "day",
        balance = whole && time.rows.length > 1,
        titles: Cell[] = [null, { value: `Inflows and outflows by ${unit}`, style: S.heading }];
      if (balance)
        titles[7] = {
          value: floor ? "Estimated balance against the minimum" : `Estimated balance at the end of each ${unit}`,
          style: S.heading,
        };
      const top = s.add(titles, 22) + 1;
      s.skip(16, 14);
      const labels: Chart["labels"] = {
          from: inTime(time.name, time.rows, 2),
          are: time.rows.map((d) => serial(d.first)),
          format: unit === "month" ? "mmm yy" : "d mmm",
        },
        place = (from: number, to: number): Chart["place"] => ({ from: [top, from], to: [top + 14, to] });
      s.charts.push({
        about: `Columns of inflows and outflows for each ${unit}. The figures are in the sheet “${time.name}”.`,
        labels,
        series: kinds.map((k) => ({
          name: k === "credit" ? "Inflows" : "Outflows",
          from: inTime(time.name, time.rows, k === "credit" ? 4 : 5),
          are: time.rows.map((d) => money(k === "credit" ? d.moneyIn : d.moneyOut)),
          color: k === "credit" ? C.water : C.buoy,
          as: "column",
        })),
        ...scale(0, Math.max(...time.rows.flatMap((d) => [d.moneyIn, d.moneyOut]))),
        place: place(2, balance ? 7 : FULL + 1),
      });
      if (!balance) return;
      const lows = time.rows.map((d) => d.low),
        ends = time.rows.map((d) => d.end);
      s.charts.push({
        about: `The estimated balance for each ${unit}${floor ? `, with a dashed line at the minimum of ${naira(floor)}` : ""}. The figures are in the sheet “${time.name}”.`,
        labels,
        series: [
          ...(one
            ? [
                {
                  name: `Lowest in the ${unit}`,
                  from: inTime(time.name, time.rows, BALANCE.low),
                  are: lows.map(money),
                  color: "#b9ddee",
                  as: "area" as const,
                },
              ]
            : []),
          {
            name: `At the end of the ${unit}`,
            from: inTime(time.name, time.rows, BALANCE.end),
            are: ends.map(money),
            color: C.water,
            as: "line",
          },
          ...(floor
            ? [
                {
                  name: "Minimum",
                  from: inTime(time.name, time.rows, BALANCE.floor),
                  are: time.rows.map(() => money(floor)),
                  color: C.risk,
                  as: "line" as const,
                  dashed: true,
                },
              ]
            : []),
        ],
        ...scale(Math.min(...lows, ...ends), Math.max(...ends, floor)),
        place: place(8, FULL + 1),
      });
    }
    /** A row of a small table: name, then figures at the right. Narrow columns between them carry the line on. */
    function small(s: Sheet, cells: Cell[], style: "head" | "row", height = 18) {
      const filler = style === "head" ? { fill: C.deep } : { line: hair };
      return s.add([null, ...Array.from({ length: FULL - 1 }, (_, i): Cell => cells[i] ?? { style: filler })], height);
    }
    function companies(s: Sheet) {
      s.add([null, { value: "By company", style: S.heading }], 22);
      const head = (value: string): Cell => ({ value, style: S.headRight }),
        cells: Cell[] = [{ value: "Company", style: S.head }];
      cells[3] = head("Transactions");
      cells[4] = head("Inflows (₦)");
      cells[6] = head("Outflows (₦)");
      cells[7] = head("Net cash flow (₦)");
      if (whole) {
        cells[9] = head("Estimated balance (₦)");
        cells[10] = head("Minimum (₦)");
      }
      small(s, cells, "head", 32);
      const some = scope.filter((b) => list.some((l) => l.b.id === b.id)),
        from = s.at + 1;
      for (const b of some) {
        const n = s.at + 1,
          own = totals(list.filter((l) => l.b.id === b.id).map((l) => l.e)),
          now = b.entries.findLast((e) => dayOf(e.at) <= last!)?.total ?? b.opening,
          row: Cell[] = [{ value: b.name, style: S.wrap }],
          figure = (value: Value, more: Style = {}): Cell => ({
            value,
            style: like(S.figure, { format: F.table, ...more }),
          });
        row[3] = figure({ formula: where("company", `$B${n}`, b.name, null), is: own.count }, { format: F.count });
        row[4] = figure({ formula: where("company", `$B${n}`, b.name, "credit"), is: money(own.moneyIn) });
        row[6] = figure({ formula: where("company", `$B${n}`, b.name, "debit"), is: money(own.moneyOut) });
        row[7] = figure({ formula: `F${n}-H${n}`, is: money(own.net) });
        if (whole) {
          const short = b.limits.floor > 0 && now < b.limits.floor;
          row[9] = figure(money(now), { format: F.balance, ...(short && { color: C.risk, bold: true }) });
          row[10] = b.limits.floor
            ? figure(money(b.limits.floor))
            : { value: "Not set", style: like(S.muted, { align: "right" }) };
        }
        small(s, row, "row", 5 + 13 * lines(b.name, 32));
        s.merge(n, 2, 3);
      }
      const n = s.at + 1,
        sum = (col: string, is: number, format: string): Cell => ({
          value: { formula: `SUM(${col}${from}:${col}${n - 1})`, is },
          style: like(S.sumRight, { format }),
        }),
        total: Cell[] = Array.from({ length: FULL - 1 }, () => ({ style: S.sum }));
      total[0] = { value: "Total", style: S.sum };
      total[3] = sum("E", t.count, F.count);
      total[4] = sum("F", money(t.moneyIn), F.table);
      total[6] = sum("H", money(t.moneyOut), F.table);
      total[7] = { value: { formula: `F${n}-H${n}`, is: money(t.net) }, style: like(S.sumRight, { format: F.table }) };
      if (whole)
        total[9] = sum(
          "K",
          money(some.reduce((a, b) => a + (b.entries.findLast((e) => dayOf(e.at) <= last!)?.total ?? b.opening), 0)),
          F.balance,
        );
      s.add([null, ...total], 20);
    }
    /** The five largest sources and destinations, taken from their own sheet. */
    function largest(s: Sheet) {
      const title: Cell[] = [null],
        place = (k: Direction) => (kinds.indexOf(k) ? 7 : 1);
      for (const k of kinds)
        title[place(k)] = { value: k === "credit" ? "Where money came from" : "Where money went", style: S.heading };
      s.add(title, 22);
      const FIVE = 5,
        row = (make: (k: Direction) => [Cell, Cell, Cell], style: Style, height: number) => {
          const cells: Cell[] = [null];
          for (const k of kinds) {
            const p = place(k),
              [who, amount, share] = make(k);
            cells[p] = who;
            cells[p + 1] = { style };
            cells[p + 2] = { style };
            cells[p + 3] = amount;
            cells[p + 4] = share;
          }
          const n = s.add(
            Array.from(cells, (c) => c ?? null),
            height,
          );
          for (const k of kinds) s.merge(n, place(k) + 1, place(k) + 3);
        };
      row(
        () => [
          { value: "Counterparty or purpose", style: S.head },
          { value: "Amount (₦)", style: S.headRight },
          { value: "Share", style: S.headRight },
        ],
        { fill: C.deep },
        22,
      );
      const most = Math.min(FIVE, Math.max(...kinds.map((k) => partners[k].length)));
      for (let i = 0; i < most; i++)
        row(
          (k) => {
            const p = partners[k][i],
              from = (j: number) => `${sheet(PARTNERS)}${at(SIDE + i, side(k) + j)}`;
            if (!p) return [{ style: S.cell }, { style: S.cell }, { style: S.cell }];
            return [
              { value: { formula: from(0), is: p.name }, style: S.wrap },
              { value: { formula: from(2), is: money(p.amount) }, style: like(S.figure, { format: F.table }) },
              {
                value: { formula: from(4), is: p.amount / (k === "credit" ? t.moneyIn : t.moneyOut) },
                style: like(S.figure, { format: F.share }),
              },
            ];
          },
          S.cell,
          5 + 13 * Math.max(...kinds.map((k) => (partners[k][i] ? lines(partners[k][i].name, 34) : 1))),
        );
    }
    /** What a careful reader would look at first, each with the transaction behind it. */
    function findings(s: Sheet) {
      const said: { label: string; text: string; e?: Entry }[] = [],
        whose = (b: CompanyBooks) => (scope.length > 1 ? `${b.name}: ` : "");
      for (const kind of ["debit", "credit"] as const) {
        const l = biggest(kind);
        if (l)
          said.push({
            label: kind === "debit" ? "Largest outflow" : "Largest inflow",
            text: `${whose(l.b)}${naira(l.e.amount)} ${kind === "debit" ? "to" : "from"} ${text(l.e)} on ${moment(l.e.at)}.`,
            e: l.e,
          });
      }
      if (whole)
        for (const b of scope.filter((b) => b.limits.floor > 0).slice(0, 6)) {
          const own = list.filter((l) => l.b.id === b.id).map((l) => l.e);
          if (!own.length) continue;
          const least = own.reduce((a, e) => (e.total < a.total ? e : a)),
            inside = b.days.filter((d) => d.day >= first! && d.day <= last!),
            bad = inside.filter((d) => d.low < b.limits.floor).length;
          said.push({
            label: bad ? "Below the minimum" : "Above the minimum",
            text: `${whose(b)}${
              bad
                ? `below the minimum of ${naira(b.limits.floor)} at some point on ${bad} of ${count(inside.length, "day")}`
                : `never below the minimum of ${naira(b.limits.floor)}`
            }. The lowest was ${naira(least.total)}, on ${moment(least.at)}.`.replace(/^[a-z]/, (c) => c.toUpperCase()),
            e: least,
          });
        }
      const large = list.filter((l) => l.e.kind === "debit" && isLarge(l.e, l.b.limits));
      if (large.length)
        said.push({
          label: "Large outgoing transfers",
          text: `${count(large.length, "payment")} over the threshold the lender set, ${naira(large.reduce((a, l) => a + l.e.amount, 0))} in all. The newest was on ${moment(large.at(-1)!.e.at)}.`,
          e: large.at(-1)!.e,
        });
      const wrong = list.find((l) => l.e.reported !== null && l.e.reported !== l.e.estimate);
      if (wrong)
        said.push({
          label: "Bank balance differs",
          text: `${whose(wrong.b)}the bank reported ${naira(wrong.e.reported!)} on ${moment(wrong.e.at)}, and the estimate is ${naira(wrong.e.estimate)}. A notification may be missing.`.replace(
            /^[a-z]/,
            (c) => c.toUpperCase(),
          ),
          e: wrong.e,
        });
      const failed = failures();
      if (failed.length)
        said.push({
          label: "Failed payments",
          text: `${count(failed.length, "payment")} failed, ${naira(failed.reduce((a, r) => a + r.amount, 0))} in all. No money moved, so ${failed.length === 1 ? "it is" : "they are"} in no total here.`,
        });
      s.add([null, { value: "What stands out", style: S.heading }], 22);
      for (const [i, one] of said.entries()) {
        const edge = i ? {} : { top: { style: "thin" as const, color: C.strong } },
          line = { ...hair, ...edge },
          cells: Cell[] = Array.from({ length: FULL - 1 }, () => ({ style: { line } }));
        cells[0] = { value: one.label, style: { bold: true, line, align: "left", indent: 1 } };
        cells[3] = { value: one.text, style: { wrap: true, line } };
        cells[10] = one.e
          ? {
              value: linked(`${x.home}/transactions/${one.e.id}`, one.e.reference),
              style: like(S.link, { align: "right", line }),
            }
          : { style: { line } };
        const n = s.add([null, ...cells], 6 + 13 * lines(one.text, 116));
        s.merge(n, 2, 4);
        s.merge(n, 5, 11);
      }
    }
  }

  /** Payments that failed among what this file covers. No money moved, so they are in no list. */
  function failures() {
    if (!whole) return [];
    return scope
      .flatMap((b) => b.refused)
      .filter((r) => (!f.from || dayOf(r.at) >= f.from) && (!f.to || dayOf(r.at) <= f.to));
  }

  function about() {
    const widths = [2.5, 32, 106, 2.5],
      failed = failures(),
      parts: [string, [string, string][]][] = [
        [
          "What is in it",
          [
            [
              "Covers",
              scope.length === 1
                ? title
                : `${count(scope.length, "company", "companies")}: ${scope.map((b) => b.name).join(", ")}`,
            ],
            [
              "Accounts",
              scope
                .flatMap((b) => b.accounts.map((a) => `${accounts.get(a.id)}${scope.length > 1 ? ` (${b.name})` : ""}`))
                .join(", "),
            ],
            ["Transactions", `${count(t.count, "transaction")}, ${when}`],
            [
              "Filters",
              filters.length ? `${filters.join(". ")}.` : "None. Every transaction of these companies is here.",
            ],
            ["Prepared", `${moment(x.at)}, by ${x.by}, ${x.institution}`],
            ["Currency", "Nigerian naira (NGN), exact to the kobo."],
            ["Times", "West Africa Time, one hour ahead of UTC. The time is empty where the bank gave only a day."],
          ],
        ],
        [
          "The sheets",
          [
            ["Summary", "The key figures, two charts, the largest names, and what stands out."],
            [
              "Transactions",
              "One row for each payment. Use the buttons in the headings to sort and filter. The totals above them follow what is shown.",
            ],
            ...(byDay ? [["By day", "Cash flow for each day, quiet days included."] as [string, string]] : []),
            ...(byMonth ? [["By month", "The same for each month."] as [string, string]] : []),
            ["By category", "What money was spent on and where it came from."],
            ["By counterparty", "Who was paid and who paid, the largest first."],
          ],
        ],
        [
          "What the columns mean",
          [
            [
              "Reference",
              "The bank’s own reference. It opens the transaction in the app, with the original email. You need to be signed in.",
            ],
            [
              "Counterparty or purpose",
              "The other side of the payment. Where the bank gave no name, what the payment was for.",
            ],
            [
              "Category",
              "Told from the words in the bank’s email by fixed lists, so the same words always get the same category.",
            ],
            [
              "Estimated balance",
              `What the app works out: the opening balance, plus credits, less debits, in the order they happened.${
                shared ? " It is given for the account, and for all accounts of the company together." : ""
              } In red when the company is below its minimum.`,
            ],
            [
              "Bank-reported balance",
              "The balance the bank printed in the email. Empty where the email gave none. It is never mixed with the estimate.",
            ],
            [
              "Bank check",
              "Match when the two balances are the same. Differs when they are not, so a notification may be missing.",
            ],
          ],
        ],
        [
          "How the figures are worked out",
          [
            [
              "Where they come from",
              "The bank’s own notification emails. A payment is counted once, however many emails the bank sent about it.",
            ],
            [
              "Formulas",
              "Totals, shares and daily figures are formulas over the Transactions sheet. If you change an amount there, they follow. The balances in that sheet come from the app and do not.",
            ],
          ],
        ],
        [
          "What is not in it",
          [
            [
              "Failed payments",
              !whole
                ? "Payments that failed are not listed, because no money moved."
                : failed.length
                  ? `${failed
                      .slice(0, 10)
                      .map((r) => `${r.reference}, ${naira(r.amount)} on ${moment(r.at)} (${r.why})`)
                      .join("; ")}${failed.length > 10 ? `; and ${failed.length - 10} more` : ""}. No money moved.`
                  : "There were none.",
            ],
            ...(x.held
              ? [
                  [
                    "Waiting for review",
                    `${count(x.held, "notification")} in the app could not be read with certainty and ${x.held === 1 ? "waits" : "wait"} for a person to review. ${x.held === 1 ? "It is" : "They are"} not in this file.`,
                  ] as [string, string],
                ]
              : []),
            ["Other money", "Cash, and accounts that are not listed above. This file is not a bank statement."],
          ],
        ],
      ];
    book.sheet(ABOUT, { widths, tab: C.strong, footer, onePage: true }, (s) => {
      masthead(s, widths, ABOUT, `${title}, ${when}`);
      for (const [heading, rows] of parts) {
        s.skip(14);
        s.add([null, { value: heading, style: S.heading }], 22);
        for (const [i, [term, said]] of rows.entries()) {
          const line = { ...hair, ...(i ? {} : { top: { style: "thin" as const, color: C.strong } }) };
          s.add(
            [
              null,
              { value: term, style: { bold: true, line, align: "left", indent: 1 } },
              { value: said, style: { wrap: true, line, align: "left", indent: 1 } },
            ],
            7 + 13 * lines(said, 122),
          );
        }
      }
    });
  }
}

/** The names that shares are put together by, as they stand in the register. */
const sharesNamed = (entries: Entry[], kind: Direction): Share[] =>
    shares(entries, kind).map((s) => ({ ...s, name: named(s.name) })),
  named = (name: string) => name.replace(/^no name given$/, "No name given"),
  /** Text that opens a page of the app. Excel takes at most 255 characters for each part. */
  linked = (address: string, text: string): Value =>
    /^https?:\/\//.test(address) && address.length < 250 && text.length < 250
      ? { formula: `HYPERLINK(${quoted(address)},${quoted(text)})`, is: text }
      : text;

/** What the list was narrowed down to, in words. The company and the days are in the headings already. */
function filtersSaid(f: Filters, scope: CompanyBooks[]): string[] {
  const account = scope.flatMap((b) => b.accounts).find((a) => a.id === f.account),
    asked =
      f.from && f.to
        ? `Asked for: ${period(f.from, f.to)}`
        : f.from
          ? `Asked for: from ${dayText(f.from)}`
          : f.to
            ? `Asked for: up to ${dayText(f.to)}`
            : null;
  return [
    f.account && `Only account ${account ? `${bankName(account.bank)} ••${account.last4}` : "that does not exist"}`,
    f.type && `Only ${f.type === "credit" ? "inflows" : "outflows"}`,
    f.category && `Only category ${categoryById(f.category)?.name ?? f.category}`,
    f.q && `Only what fits “${f.q}”`,
    asked,
  ].filter((s): s is string => !!s);
}
