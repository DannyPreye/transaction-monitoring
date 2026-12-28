import type { CompanyBooks } from "@/server/books";
import type { Filters } from "../address";
import { categoryById } from "../category";
import { fits } from "../filters";
import { totals, type Entry } from "../ledger";
import { naira, type Direction, type Kobo } from "../money";
import { period } from "../report";
import { typeName, who } from "../rules";
import { categoryShares, shares, type Share } from "../shares";
import { dayOf, daysBetween, dayText } from "../time";
import { slug } from "../words";
import { accountName, registerColumns, type Line } from "./columns";
import { formats, longest, odd, sheet } from "./look";
import { fixed, quoted } from "./write";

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
/** What the sheets are called. */
export const NAME = {
  summary: "Summary",
  all: "Transactions",
  days: "By day",
  months: "By month",
  categories: "By category",
  partners: "By counterparty",
  about: "About this file",
} as const;
/** A stretch of time that has one row: a day or a month. */
export type Stretch = { first: string; moneyIn: Kobo; moneyOut: Kobo; count: number; end: Kobo; low: Kobo };

/** The transactions that fit the filters, and what a file about them is called. */
export function choose(x: Given) {
  const f = x.filters,
    scope = x.books.filter((b) => !f.company || b.id === f.company),
    list: Line[] = scope
      .flatMap((b) => b.entries.filter((e) => fits(f, b.id, e)).map((e) => ({ b, e })))
      .sort((p, q) => p.e.at.getTime() - q.e.at.getTime()),
    title = scope.length === 1 ? scope[0].name : `${x.institution} portfolio`,
    first = list.length ? dayOf(list[0].e.at) : "",
    last = list.length ? dayOf(list.at(-1)!.e.at) : "",
    when = first && period(first, last);
  return {
    scope,
    list,
    title,
    first,
    last,
    when,
    subject: when ? `${title}: transactions, ${when}` : `${title}: no transactions`,
    filters: filtersSaid(f, scope),
    name: `${slug(title)}-transactions${last && `-${last}`}.xlsx`,
  };
}

/** Works out what more than one sheet needs, and where each figure stands, so that formulas can point to it. */
export function plan(x: Given, chosen: ReturnType<typeof choose>) {
  const { scope, list, first, last } = chosen,
    f = x.filters,
    entries = list.map((l) => l.e),
    t = totals(entries),
    kobo = entries.some((e) => e.amount % 100 || e.estimate % 100 || (e.reported ?? 0) % 100),
    F = formats(kobo),
    text = (e: Entry) => named(who(e)),
    /** Balances hold for a whole day only when no transaction of it is left out. */
    whole = !(f.account || f.type || f.category || f.q),
    /** The one company this is about, if it is about one. */
    one = scope.length === 1 ? scope[0] : null,
    floor = one && whole ? one.limits.floor : 0,
    /** What a company had at the end of the last day. */
    now = (b: CompanyBooks) => b.entries.findLast((e) => dayOf(e.at) <= last)?.total ?? b.opening,
    start = scope.reduce((a, b) => a + (b.entries.findLast((e) => dayOf(e.at) < first)?.total ?? b.opening), 0),
    wide =
      longest(
        [t.moneyIn, t.moneyOut, ...entries.flatMap((e) => [e.estimate, e.total, e.reported ?? 0])].map((n) =>
          kobo ? `${naira(Math.trunc(n / 100) * 100)}.00` : naira(n),
        ),
        13,
        28,
      ) + 2.5;

  /* The register. Its place is worked out first, because every other sheet has formulas that point to it. */
  const columns = registerColumns({ home: x.home, scope, list, text, wide, F }),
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

  const each = Map.groupBy(entries, (e) => dayOf(e.at)),
    low = new Map(one ? one.days.map((d) => [d.day, d.low]) : []),
    days: Stretch[] = [];
  for (const [i, day] of daysBetween(first, last).entries()) {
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
  const partners = { credit: sharesNamed(entries, "credit"), debit: sharesNamed(entries, "debit") },
    categories = { credit: categoryShares(entries, "credit"), debit: categoryShares(entries, "debit") },
    kinds = (["credit", "debit"] as const).filter((k) => partners[k].length);

  return {
    ...chosen,
    x,
    entries,
    t,
    F,
    text,
    whole,
    one,
    floor,
    now,
    start,
    wide,
    columns,
    HEAD,
    TOP,
    END,
    column,
    all,
    where,
    each,
    days,
    months,
    byDay,
    byMonth,
    time,
    exact,
    BALANCE,
    timeRows,
    inTime,
    partners,
    categories,
    kinds,
    /** The first row of the lists of categories and counterparties. */ SIDE: 7,
    /** The first column of the block for inflows or outflows there. */
    side: (kind: Direction) => (kinds.indexOf(kind) ? 8 : 2),
    biggest: (kind: Direction) =>
      list
        .filter((l) => l.e.kind === kind)
        .reduce<Line | null>((a, l) => (!a || l.e.amount > a.e.amount ? l : a), null),
    /** Payments that failed among what this file covers. No money moved, so they are in no list. */
    failed: whole
      ? scope
          .flatMap((b) => b.refused)
          .filter((r) => (!f.from || dayOf(r.at) >= f.from) && (!f.to || dayOf(r.at) <= f.to))
      : [],
  };
}
export type Plan = ReturnType<typeof plan>;

/** The names that shares are put together by, as they stand in the register. */
const named = (name: string) => name.replace(/^no name given$/, "No name given"),
  sharesNamed = (entries: Entry[], kind: Direction): Share[] =>
    shares(entries, kind).map((s) => ({ ...s, name: named(s.name) }));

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
    f.account && `Only account ${account ? accountName(account) : "that does not exist"}`,
    f.type && `Only ${f.type === "credit" ? "inflows" : "outflows"}`,
    f.category && `Only category ${categoryById(f.category)?.name ?? f.category}`,
    f.q && `Only what fits “${f.q}”`,
    asked,
  ].filter((s): s is string => !!s);
}
