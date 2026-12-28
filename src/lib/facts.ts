import type { CompanyBooks } from "@/server/books";
import type { Known } from "./ai-check";
import { bankName } from "./banks";
import { figuresIn } from "./figures";
import { groupAlerts } from "./groups";
import { allDays, bankCheck, totals, type Day, type Entry } from "./ledger";
import { count, naira, nairaChange, percent } from "./money";
import { checkAll, ruleById, sameWho, who, type Raised, type Refused } from "./rules";
import { categoryShares, shares } from "./shares";
import { dayOf, dayShort, dayText, momentShort } from "./time";
import { cashNow, lately, room } from "./words";

/** Words from an email, made safe to put in a list: one line, no list marks, not too long. */
export const oneLine = (said: string | null, most = 90) => {
  const t = (said ?? "")
    .replace(/[\p{Cc}\p{Cf}|<>[\]{}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return t.length > most ? `${t.slice(0, most - 1)}…` : t;
};

export type Cite = { companyId: string; entry?: Entry; refused?: Refused };
/** Names every transaction and refused payment. Two that share a reference also get the last digits of their account. */
export function namesFor(books: CompanyBooks[]) {
  const all = books.flatMap((b) => [
      ...b.entries.map((e) => ({
        companyId: b.id,
        b,
        entry: e,
        refused: undefined,
        ref: e.reference,
        account: e.accountId,
      })),
      ...b.refused.map((f) => ({
        companyId: b.id,
        b,
        entry: undefined,
        refused: f,
        ref: f.reference,
        account: f.accountId,
      })),
    ]),
    seen = Map.groupBy(all, (x) => x.ref),
    byName = new Map<string, Cite>(),
    nameOf = new Map<string, string>();
  for (const x of all) {
    const last4 = x.b.accounts.find((a) => a.id === x.account)?.last4 ?? "",
      name = seen.get(x.ref)!.length > 1 ? `${x.ref}·${last4}${x.refused ? "·refused" : ""}` : x.ref;
    byName.set(name, { companyId: x.companyId, entry: x.entry, refused: x.refused });
    nameOf.set((x.entry ?? x.refused)!.id, name);
  }
  return { byName, nameOf: (id: string) => nameOf.get(id) ?? "" };
}
export type Names = ReturnType<typeof namesFor>;

export const entryLine = (e: Entry, names: Names) =>
  `${names.nameOf(e.id)} | ${momentShort(e.at)} | ${e.kind} ${naira(e.amount)} | ${oneLine(e.about) || oneLine(who(e))} | ${naira(e.total)}${e.reported === null ? "" : ` | bank reported ${naira(e.reported)}`}`;
export const refusedLine = (f: Refused, names: Names) =>
  `${names.nameOf(f.id)} | ${momentShort(f.at)} | tried to pay ${naira(f.amount)}, no money moved | ${oneLine(f.about)} | ${oneLine(f.why)}`;
/** For one company: the payments behind any of its alerts, each with its name and the line that describes it. */
export function behindAlerts(b: CompanyBooks, names: Names): (key: string) => [string, string][] {
  const ids = new Map(checkAll(b).map((a) => [a.key, new Set(a.ids)]));
  return (key) => {
    // A payment that failed is not among the transactions, because no money moved.
    const failed = b.refused.find((f) => key === `failed:${f.accountId}:${f.reference}`);
    return failed
      ? [[names.nameOf(failed.id), refusedLine(failed, names)]]
      : b.entries.filter((e) => ids.get(key)?.has(e.id)).map((e) => [names.nameOf(e.id), entryLine(e, names)]);
  };
}
const some = (ids: string[], names: Names, most: number) =>
  `${ids.slice(0, most).map(names.nameOf).join(", ")}${ids.length > most ? ` and ${ids.length - most} more` : ""}`;

/** What belongs to one transaction alone. */
export const own = (lines: [string, string][]): Known => ({
  refs: new Map(lines.map(([name, line]) => [name, figuresIn(line)])),
  general: [],
});

const average = (days: Day[], of: (d: Day) => number) => Math.round(days.reduce((a, d) => a + of(d), 0) / days.length);
/** How the last days compare with the first ones, worked out here so that nobody else has to. */
function trend(days: Day[]) {
  const n = Math.min(5, Math.floor(days.length / 2));
  if (n < 2) return [];
  const [first, last] = [days.slice(0, n), days.slice(-n)],
    say = (list: Day[]) =>
      `${dayShort(list[0].day)} to ${dayShort(list.at(-1)!.day)}: inflows of ${naira(average(list, (d) => d.moneyIn))} and outflows of ${naira(average(list, (d) => d.moneyOut))} a day on average, ${count(
        list.reduce((a, d) => a + d.count, 0),
        "transaction",
      )} in all, lowest estimated balance ${naira(Math.min(...list.map((d) => d.low)))}`;
  return ["", `HOW THE FIRST ${n} DAYS COMPARE WITH THE LAST ${n}`, say(first), say(last)];
}

const LISTED = 250;
/**
 * Everything the AI may know about one company, as text. The app has already worked out every figure in it, so
 * nothing is left to add up.
 */
export function companyFacts(b: CompanyBooks, names: Names, brief = false): { text: string; known: Known } {
  const t = totals(b.entries),
    cash = cashNow(b),
    low = b.entries.reduce<Entry | null>((a, e) => (!a || e.total < a.total ? e : a), null),
    under = b.days.filter((d) => d.low < b.limits.floor).length,
    left = room(b),
    checks = b.accounts.map((a) => bankCheck(b.entries.filter((e) => e.accountId === a.id))),
    given = checks.reduce((a, c) => a + c.given, 0),
    agree = checks.reduce((a, c) => a + c.agree, 0),
    raised = checkAll(b).map((a) => ({ ...a, companyId: b.id, startedAt: a.from, endedAt: a.to })),
    share = (kind: "credit" | "debit") =>
      shares(b.entries, kind)
        .slice(0, brief ? 4 : 8)
        .map((s) => {
          const ids = b.entries.filter((e) => e.kind === kind && sameWho(e) === s.name.toLowerCase()).map((e) => e.id);
          return `${oneLine(s.name, 60)}${s.named ? "" : " (a purpose, the bank gave no name)"} | ${naira(s.amount)} | ${percent(s.percent)} | ${count(s.count, "payment")} | ${some(ids, names, 6)}`;
        }),
    byCategory = (kind: "credit" | "debit") =>
      categoryShares(b.entries, kind).map(
        (s) => `${s.name} | ${naira(s.amount)} | ${percent(s.percent)} | ${count(s.count, "payment")}`,
      ),
    general = [
      `COMPANY: ${oneLine(b.name)}`,
      ...b.accounts.map(
        (a) =>
          `Account: ${bankName(a.bank)} ending ${a.last4}, opened with ${naira(a.opening)} at the start of ${dayText(a.openedOn)}`,
      ),
      `Days covered: ${dayText(b.days[0].day)} to ${dayText(b.days.at(-1)!.day)}, ${count(b.days.length, "day")}. The newest day may not be over yet.`,
      `Estimated balance now: ${naira(cash)}`,
      b.limits.floor
        ? `Minimum liquidity threshold the lender set: ${naira(b.limits.floor)}. The estimated balance is ${naira(Math.abs(cash - b.limits.floor))} ${cash < b.limits.floor ? "below" : "above"} it now, and was below it at some point on ${under} of ${count(b.days.length, "day")}.`
        : "No minimum liquidity threshold is set.",
      b.limits.large
        ? `Large outgoing transfer threshold: ${naira(b.limits.large)}`
        : "No large outgoing transfer threshold is set.",
      `Total inflows: ${naira(t.moneyIn)} from ${count(t.countIn, "credit")}. Total outflows: ${naira(t.moneyOut)} in ${count(t.countOut, "debit")}. Net cash flow: ${nairaChange(t.net)}`,
      ...(low
        ? [
            `Lowest estimated balance: ${naira(low.total)} after ${names.nameOf(low.id)} on ${momentShort(low.at)}${low.total < b.limits.floor ? `, ${naira(b.limits.floor - low.total)} below the minimum` : ""}`,
          ]
        : []),
      ...(left
        ? [
            `An outgoing payment of the usual size is ${naira(left.usual)}. ${count(left.payments, "more payment")} of that size would fit before the balance reaches the minimum.`,
          ]
        : []),
      `Bank-reported balances: ${given ? `${agree} of ${given} match the estimate` : "none given"}`,
      "",
      "DAY BY DAY: day | inflows | outflows | net cash flow | transactions | lowest estimated balance | estimated balance at the end",
      ...b.days.map(
        (d) =>
          `${dayShort(d.day)} | ${naira(d.moneyIn)} | ${naira(d.moneyOut)} | ${nairaChange(d.net)} | ${d.count} | ${naira(d.low)} | ${naira(d.close)}`,
      ),
      ...trend(b.days),
      ...(lately(b.days) ? [lately(b.days)!] : []),
      "",
      "OUTFLOWS BY CATEGORY, sorted by the words in the bank's emails: category | amount | share of outflows | payments",
      ...byCategory("debit"),
      "",
      "OUTFLOWS BY COUNTERPARTY: name or purpose | amount | share of outflows | payments | transactions",
      ...share("debit"),
      "",
      "INFLOWS BY CATEGORY: category | amount | share of inflows | payments",
      ...byCategory("credit"),
      "",
      "INFLOWS BY COUNTERPARTY: name or purpose | amount | share of inflows | payments | transactions",
      ...share("credit"),
      "",
      "RISK ALERTS RAISED BY THE APP'S FIXED RULES",
      ...groupAlerts(raised).map((g) =>
        alertText(g.title, g.severity, g.alerts, ruleById(g.rule)?.about(b.limits) ?? "", names),
      ),
      ...(raised.length ? [] : ["none"]),
    ],
    behind = new Set(raised.filter((a) => a.ids.length <= 3).flatMap((a) => a.ids)),
    listed = brief
      ? b.entries.filter((e) => behind.has(e.id) || e === low || e === b.entries.at(-1)).slice(-40)
      : b.entries.slice(-LISTED),
    lines = listed.map((e): [string, string] => [names.nameOf(e.id), entryLine(e, names)]),
    refused = b.refused.map((f): [string, string] => [names.nameOf(f.id), refusedLine(f, names)]),
    text = [
      ...general,
      "",
      "FAILED PAYMENTS, NO MONEY MOVED: reference | when | amount | description | reason",
      ...(refused.length ? refused.map(([, line]) => line) : ["none"]),
      "",
      `${brief ? "SOME TRANSACTIONS WORTH KNOWING" : listed.length < b.entries.length ? `THE NEWEST ${listed.length} TRANSACTIONS` : "EVERY TRANSACTION"}, OLDEST FIRST: reference | when | credit or debit | description | estimated balance after it`,
      ...lines.map(([, line]) => line),
    ].join("\n"),
    // Transactions named in the text above the list may be cited too.
    all = b.entries.map((e): [string, string] => [names.nameOf(e.id), entryLine(e, names)]);
  return { text, known: { refs: own([...all, ...refused]).refs, general: figuresIn(general.join("\n")) } };
}
const RANK = { critical: 2, high: 1, watch: 0 };
function alertText(
  title: string,
  severity: string,
  list: (Raised & { companyId: string })[],
  about: string,
  names: Names,
) {
  // The newest one, then the most serious of the others.
  const first = [
    list[0],
    ...list
      .slice(1)
      .sort((a, b) => RANK[b.severity] - RANK[a.severity])
      .slice(0, 3),
  ].map(
    (a) =>
      `  - ${a.title}. ${a.why} (${a.facts.map((f) => `${f.label}: ${f.value}`).join("; ")})${a.ids.length ? ` Transactions: ${some(a.ids, names, 8)}` : ""}`,
  );
  return [
    `[${severity}] ${title}. The rule: ${about}`,
    ...first,
    ...(list.length > 4 ? [`  - and ${list.length - 4} more like these`] : []),
  ].join("\n");
}

/** The same for every company together, with the long lists left out. */
export function portfolioFacts(books: CompanyBooks[], names: Names): { text: string; known: Known } {
  const active = books.filter((b) => b.entries.length),
    t = totals(active.flatMap((b) => b.entries)),
    head = [
      `PORTFOLIO: ${count(active.length, "company", "companies")} with transactions`,
      `Estimated balance now, all companies together: ${naira(active.reduce((a, b) => a + cashNow(b), 0))}`,
      `Total inflows: ${naira(t.moneyIn)}. Total outflows: ${naira(t.moneyOut)}. Net cash flow: ${nairaChange(t.net)}. ${count(t.count, "transaction")}`,
      `Newest transaction: ${dayShort(
        active
          .map((b) => dayOf(b.entries.at(-1)!.at))
          .sort()
          .at(-1) ?? dayOf(new Date()),
      )}`,
    ].join("\n"),
    each = active.map((b) => companyFacts(b, names, true));
  return {
    text: [head, ...each.map((x) => x.text)].join("\n\n=====\n\n"),
    known: {
      refs: new Map(each.flatMap((x) => [...x.known.refs])),
      general: [...figuresIn(head), ...each.flatMap((x) => x.known.general)],
    },
  };
}

/** What a report on the whole portfolio shows as well: the days and the shares of all companies added together. */
export function togetherFacts(books: CompanyBooks[]): string {
  const entries = books.flatMap((b) => b.entries),
    line = (s: { name: string; amount: number; percent: number; count: number }) =>
      `${oneLine(s.name, 60)} | ${naira(s.amount)} | ${percent(s.percent)} | ${count(s.count, "payment")}`;
  return [
    "ALL COMPANIES TOGETHER",
    "",
    "DAY BY DAY, the newest 60 days: day | inflows | outflows | net cash flow | transactions",
    ...allDays(books)
      .slice(-60)
      .map(
        (d) => `${dayShort(d.day)} | ${naira(d.moneyIn)} | ${naira(d.moneyOut)} | ${nairaChange(d.net)} | ${d.count}`,
      ),
    ...(["debit", "credit"] as const).flatMap((kind) => {
      const word = kind === "debit" ? "OUTFLOWS" : "INFLOWS",
        columns = `amount | share of all ${word.toLowerCase()} | payments`;
      return [
        "",
        `${word} BY CATEGORY: category | ${columns}`,
        ...categoryShares(entries, kind).map(line),
        "",
        `${word} BY COUNTERPARTY: name or purpose | ${columns}`,
        ...shares(entries, kind).slice(0, 10).map(line),
      ];
    }),
  ].join("\n");
}
