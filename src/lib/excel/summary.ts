import type { CompanyBooks } from "@/server/books";
import { totals, type Entry } from "../ledger";
import { count, naira, type Direction } from "../money";
import { isLarge } from "../rules";
import { dayOf, dayText, moment } from "../time";
import { C, hair, like, lines, masthead, money, S, scale, sheet } from "./look";
import { NAME, type Plan } from "./plan";
import {
  at,
  fixed,
  linked,
  serial,
  type Cell,
  type Chart,
  type Sheet,
  type Style,
  type Value,
  type Workbook,
} from "./write";

/** The last column of the sheet that holds anything. */
const FULL = 12;

/** The first sheet: what a person needs to know before opening any other. It fits one page. */
export function summarySheet(book: Workbook, p: Plan) {
  const { x, title, when, filters } = p,
    widths = [2.5, 17, 17, 1.5, 17, 17, 1.5, 17, 17, 1.5, 17, 17, 2.5];
  book.sheet(NAME.summary, { widths, tab: C.deep, footer: p.subject, onePage: true, upright: true }, (s) => {
    masthead(
      s,
      widths,
      title,
      `Transactions, ${when}${filters.length ? `. ${filters.join(". ")}` : ""}`,
      x.institution,
    );
    s.skip(12);
    tiles(s, keyFigures(p));
    s.skip(16);
    charts(s, p);
    if (new Set(p.list.map((l) => l.b.id)).size > 1) {
      s.skip(16);
      companies(s, p);
    }
    s.skip(16);
    largest(s, p);
    s.skip(16);
    findings(s, p);
    s.skip(10);
    s.add(
      [
        null,
        {
          value: `Prepared ${moment(x.at)} by ${x.by}. Totals are formulas over the Transactions sheet. “${NAME.about}” says how each figure is worked out.`,
          style: S.note,
        },
      ],
      15,
    );
  });
}

type Tile = { label: string; value: Value; format?: string; note: Value; risk?: boolean; edge: string };
/** Eight figures that a person needs before anything else. */
function keyFigures(p: Plan): Tile[] {
  const { F, t, entries, list, days, each, exact, scope, one, whole, byDay, floor, last, when, text, all, BALANCE } = p;
  const n = (range: string, one: string, many: string, is: number): Value => ({
      formula: `TEXT(COUNT(${range}),"#,##0")&IF(COUNT(${range})=1," ${one}"," ${many}")`,
      is: count(is, one, many),
    }),
    top = (kind: Direction): Tile => {
      const l = p.biggest(kind),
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
  const r = p.timeRows(exact.rows),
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
    const short = scope.filter((b) => p.now(b) < b.limits.floor);
    return [
      ...flows,
      balance,
      top("credit"),
      top("debit"),
      {
        label: "Below their minimum",
        value: `${short.length} of ${scope.length}`,
        note: `companies, on ${dayText(last)}`,
        risk: short.length > 0,
        edge: C.deep,
      },
      bank,
    ];
  }
  const least = exact.rows.reduce((a, d) => (d.low < a.low ? d : a)),
    range = p.inTime(exact.name, exact.rows, BALANCE.low),
    lowest = list.find((l) => l.e.total === least.low),
    bad = days.filter((d) => d.low < floor).length;
  return [
    ...flows,
    balance,
    {
      label: "Lowest estimated balance",
      value: { formula: `MIN(${range})`, is: money(least.low) },
      format: F.naira,
      note: lowest ? moment(lowest.e.at) : "at the start",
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

/** Inflows and outflows, and beside them the estimated balance. */
function charts(s: Sheet, p: Plan) {
  const { time, whole, floor, one, kinds, inTime, BALANCE } = p;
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

/** One row for each company, when there are several. */
function companies(s: Sheet, p: Plan) {
  const { F, t, scope, list, whole, where } = p;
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
      now = p.now(b),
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
  if (whole) total[9] = sum("K", money(some.reduce((a, b) => a + p.now(b), 0)), F.balance);
  s.add([null, ...total], 20);
}

/** The five largest sources and destinations, taken from their own sheet. */
function largest(s: Sheet, p: Plan) {
  const { F, t, kinds, partners, SIDE, side } = p;
  const title: Cell[] = [null],
    place = (k: Direction) => (kinds.indexOf(k) ? 7 : 1);
  for (const k of kinds)
    title[place(k)] = { value: k === "credit" ? "Where money came from" : "Where money went", style: S.heading };
  s.add(title, 22);
  const FIVE = 5,
    row = (make: (k: Direction) => [Cell, Cell, Cell], style: Style, height: number) => {
      const cells: Cell[] = [null];
      for (const k of kinds) {
        const at = place(k),
          [who, amount, share] = make(k);
        cells[at] = who;
        cells[at + 1] = { style };
        cells[at + 2] = { style };
        cells[at + 3] = amount;
        cells[at + 4] = share;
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
        const x = partners[k][i],
          from = (j: number) => `${sheet(NAME.partners)}${at(SIDE + i, side(k) + j)}`;
        if (!x) return [{ style: S.cell }, { style: S.cell }, { style: S.cell }];
        return [
          { value: { formula: from(0), is: x.name }, style: S.wrap },
          { value: { formula: from(2), is: money(x.amount) }, style: like(S.figure, { format: F.table }) },
          {
            value: { formula: from(4), is: x.amount / (k === "credit" ? t.moneyIn : t.moneyOut) },
            style: like(S.figure, { format: F.share }),
          },
        ];
      },
      S.cell,
      5 + 13 * Math.max(...kinds.map((k) => (partners[k][i] ? lines(partners[k][i].name, 34) : 1))),
    );
}

/** What a careful reader would look at first, each with the transaction behind it. */
function findings(s: Sheet, p: Plan) {
  const { x, scope, list, whole, first, last, text, failed } = p;
  const said: { label: string; text: string; e?: Entry }[] = [],
    whose = (b: CompanyBooks) => (scope.length > 1 ? `${b.name}: ` : "");
  for (const kind of ["debit", "credit"] as const) {
    const l = p.biggest(kind);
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
        inside = b.days.filter((d) => d.day >= first && d.day <= last),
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
