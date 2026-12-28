import type { CompanyBooks } from "@/server/books";
import { bankName } from "./banks";
import { blocks } from "./chart";
import { balanceOf, flowsOf, waveOf, type Balance, type Flow } from "./drawing";
import { oneLine, type Names } from "./facts";
import { groupAlerts, type Groupable } from "./groups";
import type { Claim, Finding, Insight } from "./insight";
import { allDays, bankCheck, totals, type Day, type Entry } from "./ledger";
import { count, naira, nairaChange, type Direction, type Kobo } from "./money";
import { ruleById, RULES, who, type Severity } from "./rules";
import { categoryShares, shares, type Share } from "./shares";
import { dayOf, dayShort, dayText, moment, momentShort } from "./time";
import { cashNow, latest, room, STATUS } from "./words";

export const WHEN = { today: "Today", week: "This week", month: "This month" } as const;
/** The words of a report. AI writes them, or fixed rules when there is no AI. */
export type Words = {
  /** The conclusion, in one sentence. */ headline: Claim;
  summary: Claim[];
  position: Claim[];
  cashFlow: Claim[];
  partners: Claim[];
  /** In a report on the whole portfolio: what there is to say about each company. */
  companies: { name: string; said: Claim[] }[];
  risks: Insight["risks"];
  unusual: Finding[];
  actions: (Finding & { when: keyof typeof WHEN })[];
  questions: Claim[];
  checks: Insight["checks"];
};

export type Tone = "risk" | "quiet";
export type Cell =
  | string
  | {
      text: string;
      tone?: Tone;
      strong?: boolean;
      /** A transaction, by the name the report gives it. */ ref?: string;
      /** A share of the whole, drawn as a bar in the colour of its direction. */ bar?: {
        percent: number;
        kind: Direction;
      };
      level?: Severity;
    };
export type Column = { label: string; /** Its part of the width. */ width: number; right?: boolean };
export type Stat = { label: string; value: string; note: string; tone?: Tone };
export type Item = Finding & { level?: Severity; when?: keyof typeof WHEN };
export type Block =
  | { is: "text"; said: Claim[] }
  | { is: "heading"; text: string }
  | { is: "findings"; items: Item[]; numbered?: boolean }
  | { is: "questions"; items: Claim[] }
  | { is: "terms"; items: [term: string, meaning: string][] }
  | { is: "table"; no: number; title: string; columns: Column[]; rows: Cell[][]; total?: Cell[]; note?: string }
  | { is: "balance"; no: number; title: string; balance: Balance }
  | { is: "flows"; no: number; title: string; flows: Flow[] };
export type Section = {
  /** "1" and on, then "A" and on for what comes after the report itself. */ no: string;
  title: string;
  blocks: Block[];
};
/**
 * A finished report, with every figure in it as it stood when it was written. It is saved like this, and the page and
 * the PDF are both drawn from it, so they say the same and an old report never changes.
 */
export type Report = {
  /** Raise it when this shape changes. */ shape: 1;
  about: "company" | "portfolio";
  title: string;
  institution: string;
  from: string;
  to: string;
  /** The newest transaction in it. */ upTo: string;
  at: string;
  by: string;
  /** The conclusion, for the first page. */ headline: Claim;
  glance: Stat[];
  sections: Section[];
  /** The balance over time, from 0 to 1, for the cover. */ wave: number[];
  /** Where each reference leads. */ links: Record<string, string>;
  /** Who wrote the words, and how they did when they were checked. */
  words: { by: "ai" | "rules"; model: string | null; checks: Insight["checks"] };
};

export type ReportAlert = Groupable & { id: string; key: string; status: keyof typeof STATUS; why: string };
export type ReportNote = {
  kind: "note" | "action" | "status";
  body: string;
  dueOn: string | null;
  doneAt: Date | null;
  at: Date;
  author: string | null;
  alertTitle: string | null;
};
export type Given = {
  institution: string;
  by: string;
  at: Date;
  /** What it is about: one company, or every company with transactions. */ books: CompanyBooks[];
  /** Companies of the portfolio that have no transactions yet, by name. */ without?: string[];
  alerts: ReportAlert[];
  /** What people recorded, by company. */ notes: Map<string, ReportNote[]>;
  names: Names;
  words: Words;
  /** Empty when fixed rules wrote the words. */ model: string | null;
};

const text = (...said: string[]): Block => ({ is: "text", said: said.map((text) => ({ text, refs: [] })) }),
  table = (title: string, columns: Column[], rows: Cell[][], more: { total?: Cell[]; note?: string } = {}): Block => ({
    is: "table",
    no: 0,
    title,
    columns,
    rows,
    ...more,
  }),
  col = (label: string, width: number, right?: boolean): Column => ({ label, width, right }),
  open = (alerts: ReportAlert[]) => alerts.filter((a) => a.status !== "resolved"),
  serious = (alerts: ReportAlert[]) => alerts.filter((a) => a.severity !== "watch").length,
  checksOf = (books: CompanyBooks[]) =>
    books
      .flatMap((b) => b.accounts.map((a) => bankCheck(b.entries.filter((e) => e.accountId === a.id))))
      .reduce((a, c) => ({ given: a.given + c.given, agree: a.agree + c.agree }), { given: 0, agree: 0 }),
  lowest = (b: CompanyBooks) => b.entries.reduce((a: Entry, e) => (e.total < a.total ? e : a), b.entries[0]),
  daysUnder = (b: CompanyBooks) => b.days.filter((d) => d.low < b.limits.floor).length,
  /** The rows of a table that would otherwise go on for pages. */
  most = <T>(list: T[], n: number, word: string) => ({
    list: list.slice(0, n),
    note: list.length > n ? `The first ${n} of ${count(list.length, word)}.` : undefined,
  });

/** What a person needs before they read a word. */
function glance(books: CompanyBooks[], alerts: ReportAlert[], several: boolean): Stat[] {
  const t = totals(books.flatMap((b) => b.entries)),
    left = open(alerts),
    { given, agree } = checksOf(books),
    [b] = books,
    now = books.reduce((a, x) => a + cashNow(x), 0),
    above = now - b.limits.floor,
    low = lowest(b),
    under = daysUnder(b),
    short = books.filter((x) => cashNow(x) < x.limits.floor).length;
  return [
    {
      label: "Estimated balance",
      value: naira(now),
      note: several
        ? count(books.length, "company", "companies")
        : b.limits.floor
          ? `${naira(Math.abs(above))} ${above < 0 ? "below" : "above"} the minimum`
          : "No minimum is set",
      tone: !several && above < 0 ? "risk" : undefined,
    },
    { label: "Total inflows", value: naira(t.moneyIn), note: count(t.countIn, "credit") },
    { label: "Total outflows", value: naira(t.moneyOut), note: count(t.countOut, "debit") },
    { label: "Net cash flow", value: nairaChange(t.net), note: count(t.count, "transaction") },
    ...(several
      ? [
          {
            label: "Below their minimum now",
            value: `${short} of ${books.length}`,
            note: "companies",
            tone: short ? ("risk" as const) : undefined,
          },
        ]
      : [
          {
            label: "Lowest estimated balance",
            value: naira(low.total),
            note: momentShort(low.at),
            tone: low.total < b.limits.floor ? ("risk" as const) : undefined,
          },
          {
            label: "Days below the minimum",
            value: b.limits.floor ? `${under} of ${b.days.length}` : "Not set",
            note: b.limits.floor ? `Minimum ${naira(b.limits.floor)}` : "No minimum is set",
            tone: under ? ("risk" as const) : undefined,
          },
        ]),
    {
      label: "Outstanding risk alerts",
      value: left.length.toLocaleString("en-US"),
      note: `${serious(left)} high or urgent`,
      tone: serious(left) ? "risk" : undefined,
    },
    {
      label: "Bank-reported balances",
      value: given ? `${agree.toLocaleString("en-US")} of ${given.toLocaleString("en-US")}` : "None",
      note: given ? "match the estimate" : "given by the bank yet",
      tone: agree < given ? "risk" : undefined,
    },
    ...(several
      ? [
          {
            label: "Failed payments",
            value: books.reduce((a, x) => a + x.refused.length, 0).toLocaleString("en-US"),
            note: "no money moved",
          },
        ]
      : []),
  ];
}

/** Cash flow by day, or by week or month once there are many days. */
function byTime(days: Day[], floor: Kobo | null): Block {
  const some = blocks(days),
    one = some.every((b) => b.first === b.last);
  return table(
    one ? "Cash flow by day" : "Cash flow by period",
    [
      col(one ? "Day" : "Period", floor === null ? 28 : 18),
      col("Inflows", 20, true),
      col("Outflows", 20, true),
      col("Net cash flow", 21, true),
      ...(floor === null ? [col("Transactions", 15, true)] : [col("Lowest", 18, true), col("At the end", 18, true)]),
    ],
    some.map((b) => {
      const inside = days.filter((d) => d.day >= b.first && d.day <= b.last),
        balance = (kobo: Kobo): Cell => ({
          text: naira(kobo),
          tone: floor !== null && kobo < floor ? "risk" : undefined,
        });
      return [
        one ? dayShort(b.first) : `${dayShort(b.first)} to ${dayShort(b.last)}`,
        naira(b.moneyIn),
        naira(b.moneyOut),
        nairaChange(b.moneyIn - b.moneyOut),
        ...(floor === null
          ? [b.count.toLocaleString("en-US")]
          : [balance(Math.min(...inside.map((d) => d.low))), balance(inside.at(-1)!.close)]),
      ];
    }),
    {
      total: [
        "Total",
        naira(days.reduce((a, d) => a + d.moneyIn, 0)),
        naira(days.reduce((a, d) => a + d.moneyOut, 0)),
        nairaChange(days.reduce((a, d) => a + d.net, 0)),
        ...(floor === null ? [days.reduce((a, d) => a + d.count, 0).toLocaleString("en-US")] : ["", ""]),
      ],
      note: floor ? "In red: below the minimum liquidity threshold." : undefined,
    },
  );
}

const shareTable = (kind: Direction, title: string, first: string, list: Share[], word: string): Block => {
  const { list: top, note } = most(list, 10, word);
  return table(
    title,
    [col(first, 42), col("Payments", 13, true), col("Amount", 21, true), col("Share", 24, true)],
    top.map((s) => [
      oneLine(s.name, 70),
      s.count.toLocaleString("en-US"),
      naira(s.amount),
      { text: `${s.percent.toFixed(1)}%`, bar: { percent: s.percent, kind } },
    ]),
    { note },
  );
};
/** Where money comes from and goes to: by category first, then by name. */
const partnerTables = (entries: Entry[]): Block[] =>
  (["debit", "credit"] as const).flatMap((kind) => {
    const word = kind === "debit" ? "Outflows" : "Inflows",
      named = shares(entries, kind);
    return named.length
      ? [
          shareTable(kind, `${word} by category`, "Category", categoryShares(entries, kind), "category"),
          shareTable(kind, `${word} by counterparty or purpose`, "Counterparty or purpose", named, "name"),
        ]
      : [];
  });

/** Every alert the fixed rules raised, those of one kind together. */
function alertTable(books: CompanyBooks[], alerts: ReportAlert[], several: boolean): Block {
  const nameOf = new Map(books.map((b) => [b.id, b.name]));
  if (!alerts.length) return text("The app’s fixed rules raised no risk alerts in this period.");
  const { list, note } = most(groupAlerts(alerts), 40, "kind");
  return table(
    "Risk alerts raised by the app’s fixed rules",
    [
      ...(several ? [col("Company", 21)] : []),
      col("Alert", several ? 22 : 27),
      col("Level", 11),
      col("Raised", 9, true),
      col("Outstanding", 13, true),
      col("The newest", several ? 24 : 40),
    ],
    list.map((g) => [
      ...(several ? [nameOf.get(g.companyId) ?? ""] : []),
      ruleById(g.rule)?.name ?? g.title,
      { text: "", level: g.severity },
      String(g.alerts.length),
      String(open(g.alerts).length),
      `${momentShort(g.newest.startedAt)}. ${g.newest.title}`,
    ]),
    { note },
  );
}

const failedTable = (books: CompanyBooks[], names: Names, several: boolean): Block[] => {
  const all = books
    .flatMap((b) => b.refused.map((f) => ({ b, f })))
    .sort((x, y) => y.f.at.getTime() - x.f.at.getTime());
  if (!all.length) return [];
  const { list, note } = most(all, 25, "failed payment");
  return [
    table(
      "Payments that failed",
      [
        ...(several ? [col("Company", 20)] : []),
        col("Reference", 17),
        col("When", 15),
        col("Amount", 16, true),
        col("What the bank said", several ? 32 : 52),
      ],
      list.map(({ b, f }) => [
        ...(several ? [b.name] : []),
        { text: names.nameOf(f.id), ref: names.nameOf(f.id) },
        momentShort(f.at),
        naira(f.amount),
        oneLine(f.why, 160),
      ]),
      { note: note ?? "No money moved, so they are not in any total or balance." },
    ),
  ];
};

/** What people at the lender wrote down: observations, planned actions and what became of them. */
function record(books: CompanyBooks[], notes: Given["notes"], several: boolean): Block[] {
  const all = books
    .flatMap((b) => (notes.get(b.id) ?? []).map((n) => ({ b, n })))
    .filter(({ n }) => n.kind !== "status")
    .sort((x, y) => y.n.at.getTime() - x.n.at.getTime());
  if (!all.length) return [text("Nobody has recorded an observation or an action in this period.")];
  const { list, note } = most(all, 40, "entry");
  return [
    table(
      "Observations and actions, the newest first",
      [
        col("When", 15),
        col("Who", 17),
        ...(several ? [col("Company", 18)] : []),
        col("What", several ? 32 : 46),
        col("State", 18),
      ],
      list.map(({ b, n }) => [
        momentShort(n.at),
        n.author ?? "Waterline",
        ...(several ? [b.name] : []),
        oneLine(`${n.body}${n.alertTitle ? ` (On the alert: ${n.alertTitle})` : ""}`, 400),
        n.kind === "note"
          ? "Observation"
          : n.doneAt
            ? `Done ${dayShort(dayOf(n.doneAt))}`
            : n.dueOn
              ? `To do by ${dayShort(n.dueOn)}`
              : "To do",
      ]),
      { note },
    ),
  ];
}

type Unnumbered = Omit<Section, "no"> & { appendix?: boolean };
/** Numbers the sections, and the tables and figures through the whole report, so that anyone can point at one. */
function numbered(sections: Unnumbered[]): Section[] {
  const main = sections.filter((s) => !s.appendix).length;
  let [tables, figures] = [0, 0];
  return sections.map(({ title, blocks }, i) => ({
    no: i < main ? String(i + 1) : String.fromCharCode(65 + i - main),
    title,
    blocks: blocks.map((b) =>
      b.is === "table" ? { ...b, no: ++tables } : b.is === "balance" || b.is === "flows" ? { ...b, no: ++figures } : b,
    ),
  }));
}

const TERMS: [string, string][] = [
  [
    "Estimated balance",
    "What the app works out: the opening balance, plus credits, less debits, in the order they happened.",
  ],
  ["Bank-reported balance", "The balance the bank printed in an email. It is never mixed with the estimated one."],
  ["Inflows and outflows", "Money received (credits) and money paid out (debits) that the bank says was completed."],
  ["Net cash flow", "Inflows less outflows. Below zero, more was paid out than came in."],
  [
    "Minimum liquidity threshold",
    "The balance the lender does not want the company to fall below. The lender sets it for each company.",
  ],
  ["Large outgoing transfer", "One payment out that is over the threshold the lender set for the company."],
  ["Pass-through payment", "Money that comes in and leaves again within minutes, almost in full."],
  [
    "Failed payment",
    "A payment the bank says did not go through. No money moved, so it is in no total and no balance.",
  ],
  ["Outstanding", "An alert that nobody has resolved yet. It is open or under review."],
];

/** How the report was made, what it rests on, and what it cannot show. */
function basis(x: Given, several: boolean): Block[] {
  const { given, agree } = checksOf(x.books),
    c = x.words.checks;
  return [
    text(
      "Every figure comes from the bank’s own notification emails. The app reads the amount, the time and the reference in each one, and counts a payment once, however many emails the bank sent about it. It records a payment only when the email says plainly that the money moved.",
      `The estimated balance starts from the opening balance recorded for each account, adds every credit and takes off every debit in time order. ${given ? `The bank printed a balance of its own in ${count(given, "email")}. ${agree === given ? "All of them match" : `${agree} of them match`} the estimate.` : "The bank has not printed a balance in any email yet, so there is nothing to compare it with."}`,
    ),
    table(
      "Accounts covered",
      [
        ...(several ? [col("Company", 24)] : []),
        col("Account", several ? 22 : 32),
        col("Opening balance", several ? 20 : 24, true),
        col("From", 14, true),
        col("Transactions", 14, true),
        col("Bank balances", several ? 14 : 18, true),
      ],
      x.books.flatMap((b) =>
        b.accounts.map((a) => {
          const own = b.entries.filter((e) => e.accountId === a.id),
            check = bankCheck(own);
          return [
            ...(several ? [b.name] : []),
            `${bankName(a.bank)}, ending ${a.last4}`,
            naira(a.opening),
            dayText(a.openedOn),
            own.length.toLocaleString("en-US"),
            check.given ? `${check.agree} of ${check.given} match` : "None given",
          ];
        }),
      ),
    ),
    several
      ? table(
          "Thresholds the lender set",
          [col("Company", 40), col("Minimum liquidity", 30, true), col("Large outgoing transfer", 30, true)],
          x.books.map((b) => [
            b.name,
            b.limits.floor ? naira(b.limits.floor) : "Not set",
            b.limits.large ? `Over ${naira(b.limits.large)}` : "Not set",
          ]),
        )
      : table(
          "What raises a risk alert for this company",
          [col("Alert", 30), col("Raised when", 70)],
          RULES.map((r) => [r.name, r.about(x.books[0].limits)]),
          { note: "The thresholds are the lender’s own. A monitoring lead can change them for each company." },
        ),
    { is: "heading", text: "How the words were written" },
    x.model
      ? text(
          `AI (${x.model}) wrote the paragraphs, findings, recommendations and questions, from figures the app had already worked out. It was asked to explain them and never to calculate. The app then looked up ${count(c.figures, "figure")} and ${count(c.references, "reference")} in its ${count(c.claims, "statement")}, and all of them are in the records.${c.removed.length ? ` ${count(c.removed.length, "statement")} did not match and ${c.removed.length === 1 ? "was" : "were"} taken out.` : ""}`,
          "That check finds a figure that is wrong. It cannot find a true figure that is used in a wrong sense, so open the transactions behind a statement before acting on it.",
        )
      : text(
          "Fixed rules put these words together from the same figures, without AI. They say what happened, and do not weigh it.",
        ),
    { is: "heading", text: "What this report cannot show" },
    text(
      ...(x.without?.length
        ? [
            `${count(x.without.length, "company", "companies")} in the portfolio ${x.without.length === 1 ? "has" : "have"} no transactions yet, so ${x.without.length === 1 ? "it is" : "they are"} not in this report: ${x.without.slice(0, 12).join(", ")}${x.without.length > 12 ? " and others" : ""}.`,
          ]
        : []),
      "This is not a bank statement or an audit. A payment the bank never wrote about is missing from it. Money the company holds in accounts that are not listed above, or in cash, is not in it either. The emails say what was paid and often to whom, but not why.",
    ),
  ];
}

/** Every transaction the words name, in time order, so a reader can look each one up without the app. */
function cited(x: Given): Unnumbered[] {
  const w = x.words,
    all = [
      w.headline,
      ...w.summary,
      ...w.position,
      ...w.cashFlow,
      ...w.partners,
      ...w.companies.flatMap((c) => c.said),
      ...w.risks,
      ...w.unusual,
      ...w.actions,
      ...w.questions,
    ],
    found = [...new Set(all.flatMap((c) => c.refs))]
      .flatMap((name) => {
        const cite = x.names.byName.get(name),
          t = cite?.entry ?? cite?.refused;
        return cite && t ? [{ name, cite, t }] : [];
      })
      .sort((a, b) => a.t.at.getTime() - b.t.at.getTime());
  if (!found.length) return [];
  return [
    {
      title: "Transactions cited",
      appendix: true,
      blocks: [
        table(
          "Transactions the words of this report rest on",
          [
            col("Reference", 17),
            col("When", 15),
            col("Description", 32),
            col("Amount", 18, true),
            col("Balance after", 18, true),
          ],
          found.map(({ name, cite, t }) => [
            { text: name, ref: name },
            momentShort(t.at),
            oneLine(t.about, 110) || oneLine(who(t), 110),
            cite.entry ? `${cite.entry.kind === "credit" ? "+" : "−"}${naira(t.amount)}` : naira(t.amount),
            cite.entry ? naira(cite.entry.total) : { text: "Failed", tone: "risk" },
          ]),
          {
            note: "Balances are estimated. In the PDF, each reference opens the transaction with its email in the app.",
          },
        ),
      ],
    },
  ];
}

/** The sections about a single company. */
function oneCompany(x: Given): Unnumbered[] {
  const [b] = x.books,
    w = x.words,
    t = totals(b.entries),
    now = cashNow(b),
    low = lowest(b),
    left = room(b),
    newest = b.entries.at(-1)!,
    above = now - b.limits.floor;
  return [
    {
      title: "Financial position and liquidity",
      blocks: [
        { is: "text", said: w.position },
        { is: "balance", no: 0, title: "Estimated balance against the minimum", balance: balanceOf(b) },
        table(
          "How the estimated balance moved",
          [col("", 70), col("Amount", 30, true)],
          [
            [`Opening balance at the start of ${dayText(b.days[0].day)}`, naira(b.opening)],
            [`Total inflows, ${count(t.countIn, "credit")}`, nairaChange(t.moneyIn)],
            [`Total outflows, ${count(t.countOut, "debit")}`, nairaChange(-t.moneyOut)],
          ],
          { total: [`Estimated balance, ${moment(newest.at)}`, naira(now)] },
        ),
        table(
          "Room to pay",
          [col("", 58), col("", 42, true)],
          [
            ["Minimum liquidity threshold", b.limits.floor ? naira(b.limits.floor) : "Not set"],
            ...(b.limits.floor
              ? [
                  [
                    above < 0 ? "Below the minimum now by" : "Above the minimum now by",
                    { text: naira(Math.abs(above)), tone: above < 0 ? "risk" : undefined } satisfies Cell,
                  ],
                  ["Days on which it was below the minimum", `${daysUnder(b)} of ${b.days.length}`],
                ]
              : []),
            ["Lowest estimated balance", `${naira(low.total)}, ${momentShort(low.at)}`],
            ...(left
              ? [
                  ["An outgoing payment of the usual size", naira(left.usual)],
                  ["Payments of that size before the minimum is reached", left.payments.toLocaleString("en-US")],
                ]
              : []),
          ],
          left ? { note: "The usual size is the middle one of all outgoing payments, put in order of size." } : {},
        ),
      ],
    },
    {
      title: "Cash flow",
      blocks: [
        { is: "text", said: w.cashFlow },
        { is: "flows", no: 0, title: "Inflows and outflows", flows: flowsOf(b.days) },
        byTime(b.days, b.limits.floor),
      ],
    },
    {
      title: "Where money comes from and where it goes",
      blocks: [{ is: "text", said: w.partners }, ...partnerTables(b.entries)],
    },
  ];
}

/** The sections about every company together, then each by itself. */
function everyCompany(x: Given, days: Day[]): Unnumbered[] {
  const w = x.words,
    own = (id: string) => x.alerts.filter((a) => a.companyId === id);
  return [
    {
      title: "The companies compared",
      blocks: [
        { is: "text", said: w.position },
        table(
          "Where each company stands",
          [
            col("Company", 23),
            col("Estimated balance", 18, true),
            col("Minimum", 16, true),
            col("Lowest", 17, true),
            col("Days below", 12, true),
            col("Alerts", 14, true),
          ],
          x.books.map((b) => [
            { text: b.name, strong: true },
            { text: naira(cashNow(b)), tone: cashNow(b) < b.limits.floor ? "risk" : undefined },
            b.limits.floor ? naira(b.limits.floor) : "Not set",
            { text: naira(lowest(b).total), tone: lowest(b).total < b.limits.floor ? "risk" : undefined },
            b.limits.floor ? `${daysUnder(b)} of ${b.days.length}` : "Not set",
            `${open(own(b.id)).length} open`,
          ]),
          { note: "In red: below the minimum liquidity threshold. Alerts are the outstanding ones." },
        ),
      ],
    },
    {
      title: "Cash flow across the portfolio",
      blocks: [
        { is: "text", said: w.cashFlow },
        { is: "flows", no: 0, title: "Inflows and outflows, all companies together", flows: flowsOf(days) },
        table(
          "Cash flow by company",
          [
            col("Company", 28),
            col("Inflows", 20, true),
            col("Outflows", 20, true),
            col("Net cash flow", 18, true),
            col("Transactions", 14, true),
          ],
          x.books.map((b) => {
            const t = totals(b.entries);
            return [b.name, naira(t.moneyIn), naira(t.moneyOut), nairaChange(t.net), t.count.toLocaleString("en-US")];
          }),
          {
            total: (() => {
              const t = totals(x.books.flatMap((b) => b.entries));
              return [
                "Total",
                naira(t.moneyIn),
                naira(t.moneyOut),
                nairaChange(t.net),
                t.count.toLocaleString("en-US"),
              ];
            })(),
          },
        ),
        byTime(days, null),
      ],
    },
    {
      title: "Company by company",
      blocks: [
        ...(w.companies.length < x.books.length
          ? [
              text(
                `This part covers ${count(w.companies.length, "company", "companies")} of ${x.books.length}, the ones that need attention first. The tables cover all of them.`,
              ),
            ]
          : []),
        ...w.companies.flatMap(({ name, said }): Block[] => {
          const b = x.books.find((b) => b.name === name);
          return b
            ? [
                { is: "heading", text: name },
                { is: "text", said },
                { is: "balance", no: 0, title: `Estimated balance of ${name}`, balance: balanceOf(b) },
              ]
            : [];
        }),
      ],
    },
    {
      title: "Where money comes from and where it goes",
      blocks: [{ is: "text", said: w.partners }, ...partnerTables(x.books.flatMap((b) => b.entries))],
    },
  ];
}

/** Puts the finished figures and the words together into a report. */
export function compose({ model: id, ...given }: Given): Report {
  // "anthropic/claude-sonnet-5.6" is a name for machines.
  const x = { ...given, model: id && id.split("/").at(-1)! };
  const several = x.books.length > 1,
    w = x.words,
    days = several ? allDays(x.books) : x.books[0].days,
    upTo = latest(x.books)!,
    sections = numbered([
      { title: "Executive summary", blocks: [{ is: "text", said: w.summary }] },
      ...(several ? everyCompany(x, days) : oneCompany(x)),
      {
        title: "Risk assessment",
        blocks: [
          w.risks.length ? { is: "findings", items: w.risks } : text("No risk is building up right now."),
          alertTable(x.books, x.alerts, several),
        ],
      },
      {
        title: "Unusual activity",
        blocks: [
          w.unusual.length
            ? { is: "findings", items: w.unusual }
            : text("Nothing out of the ordinary stands out in this period."),
          ...failedTable(x.books, x.names, several),
        ],
      },
      {
        title: "Recommendations",
        blocks: [
          w.actions.length
            ? { is: "findings", items: w.actions, numbered: true }
            : text("There is nothing to recommend right now."),
        ],
      },
      ...(w.questions.length
        ? [
            {
              title: several ? "Questions for the companies" : "Questions for the company",
              blocks: [{ is: "questions" as const, items: w.questions }],
            },
          ]
        : []),
      { title: "Observations and actions on record", blocks: record(x.books, x.notes, several) },
      { title: "Basis of this report", blocks: basis(x, several) },
      ...cited(x),
      { title: "Terms used", appendix: true, blocks: [{ is: "terms", items: TERMS }] },
    ]);
  return {
    shape: 1,
    about: several ? "portfolio" : "company",
    title: several ? `${x.institution} portfolio` : x.books[0].name,
    institution: x.institution,
    from: days[0].day,
    to: dayOf(upTo),
    upTo: upTo.toISOString(),
    at: x.at.toISOString(),
    by: x.by,
    headline: w.headline,
    glance: glance(x.books, x.alerts, several),
    sections,
    wave: waveOf(x.books),
    links: Object.fromEntries(
      [...new Set([...w.headline.refs, ...sections.flatMap((s) => s.blocks.flatMap(namesIn))])].flatMap((name) => {
        const to = x.names.byName.get(name),
          alert =
            to?.refused && x.alerts.find((a) => a.key === `failed:${to.refused!.accountId}:${to.refused!.reference}`);
        return to?.entry
          ? [[name, `/transactions/${to.entry.id}`]]
          : to?.refused
            ? [[name, alert ? `/alerts/${alert.id}` : "/alerts"]]
            : [];
      }),
    ),
    words: { by: x.model ? "ai" : "rules", model: x.model, checks: w.checks },
  };
}
/** The references a part of a report names. */
function namesIn(b: Block): string[] {
  if (b.is === "text") return b.said.flatMap((c) => c.refs);
  if (b.is === "findings" || b.is === "questions") return b.items.flatMap((c) => c.refs);
  if (b.is === "table") return b.rows.flatMap((r) => r.flatMap((c) => (typeof c === "object" && c.ref ? [c.ref] : [])));
  return [];
}

/** "21 to 31 December 2026", or with both months when they differ. */
export function period(from: string, to: string) {
  const long = (day: string, how: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...how }).format(new Date(`${day}T00:00:00Z`)),
    end = long(to, { day: "numeric", month: "long", year: "numeric" });
  if (from === to) return end;
  const year = from.slice(0, 4) !== to.slice(0, 4),
    month = year || from.slice(5, 7) !== to.slice(5, 7);
  return `${long(from, { day: "numeric", ...(month && { month: "long" }), ...(year && { year: "numeric" }) })} to ${end}`;
}
/** What the file is called: "alpha-commodities-report-2026-12-31.pdf". */
export const fileName = (r: Pick<Report, "title" | "to">, ending = "pdf") =>
  `${
    r.title
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60) || "portfolio"
  }-report-${r.to}.${ending}`;
