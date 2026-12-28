import type { CompanyBooks } from "@/server/books";
import type { Names } from "./facts";
import type { Claim } from "./insight";
import { bankCheck } from "./ledger";
import { count, naira, percent } from "./money";
import { plainInsight } from "./plain-insight";
import type { Words } from "./report";
import { checkAll } from "./rules";
import { shares } from "./shares";
import { dayShort, momentShort } from "./time";
import { cashNow, lately, room, shortName, standing } from "./words";

/** What to ask about each kind of alert. */
const QUESTIONS: Record<string, string> = {
  "failed-payment": "What was the failed payment for, and when and from what money will it be paid?",
  "low-balance": "Which payments are due in the next days, and what money is expected before then?",
  "pass-through": "Who stands at each end of the payments that came in and left again within minutes?",
  "large-payment": "Which contracts or invoices stand behind the largest transfers?",
  "outflow-jump": "What changed on the days with far higher outflows, and will it go on?",
  "income-fall": "Which customers paid less than before, and why?",
  drain: "What will bring inflows back above outflows, and when?",
  "one-payee": "What would happen if the counterparty that receives the largest share stopped supplying?",
  "unlike-before": "What was the payment for that was far above the earlier ones?",
  "bank-gap": "Can the company send a bank statement for the days on which the two balances differ?",
};
const WHEN_FOR = { critical: "today", high: "week", watch: "month" } as const,
  none = (text: string): Claim => ({ text, refs: [] });

/** How one company stands, in a few plain sentences. */
function position(b: CompanyBooks, names: Names): Claim[] {
  const low = b.entries.reduce((a, e) => (e.total < a.total ? e : a), b.entries[0]),
    left = room(b),
    checks = b.accounts.map((a) => bankCheck(b.entries.filter((e) => e.accountId === a.id))),
    given = checks.reduce((a, c) => a + c.given, 0),
    agree = checks.reduce((a, c) => a + c.agree, 0);
  return [
    none(standing(b)),
    {
      text: `The lowest estimated balance was ${naira(low.total)}, on ${momentShort(low.at)}.${left ? ` An outgoing payment of the usual size is ${naira(left.usual)}, and ${left.payments ? `${count(left.payments, "more payment")} of that size would fit before the balance reaches the minimum` : "not one more of that size fits without falling below the minimum"}.` : ""}`,
      refs: [names.nameOf(low.id)],
    },
    ...(given
      ? [
          none(
            `The bank printed a balance in ${count(given, "email")}, and ${agree === given ? "all" : agree} of them match the estimate.`,
          ),
        ]
      : []),
  ];
}
/** How money ran in and out of one company. */
function flow(b: CompanyBooks): Claim[] {
  const most = b.days.reduce((a, d) => (d.moneyOut > a.moneyOut ? d : a), b.days[0]),
    best = b.days.reduce((a, d) => (d.moneyIn > a.moneyIn ? d : a), b.days[0]),
    now = lately(b.days);
  return [
    ...(now ? [none(now)] : []),
    ...(b.days.length > 1
      ? [
          none(
            `Inflows were highest on ${dayShort(best.day)}, at ${naira(best.moneyIn)}. Outflows were highest on ${dayShort(most.day)}, at ${naira(most.moneyOut)}.`,
          ),
        ]
      : []),
  ];
}
function partners(books: CompanyBooks[]): Claim[] {
  const entries = books.flatMap((b) => b.entries);
  return (["debit", "credit"] as const).flatMap((kind) => {
    const [top] = shares(entries, kind);
    return top
      ? [
          none(
            `The largest share of ${kind === "debit" ? "outflows went on" : "inflows came from"} “${top.name}”: ${naira(top.amount)}, or ${percent(top.percent)}, in ${count(top.count, "payment")}.`,
          ),
        ]
      : [];
  });
}

/** The words of a report from fixed rules, for when AI is off, out of budget or cannot be reached. */
export function plainWords(books: CompanyBooks[], names: Names): Words {
  const said = plainInsight(books, names),
    several = books.length > 1,
    // The company with the least room above its minimum comes first.
    tight = [...books].sort((a, b) => cashNow(a) - a.limits.floor - (cashNow(b) - b.limits.floor)),
    raised = new Set(books.flatMap((b) => checkAll(b).map((a) => a.rule)));
  return {
    headline: said.headline,
    summary: said.summary,
    position: several ? tight.map((b) => none(standing(b))) : position(books[0], names),
    cashFlow: several
      ? tight.flatMap((b) => {
          const now = lately(b.days);
          return now ? [none(`${shortName(b.name)}: ${now}`)] : [];
        })
      : flow(books[0]),
    partners: partners(books),
    companies: several ? tight.slice(0, 8).map((b) => ({ name: b.name, said: position(b, names) })) : [],
    risks: said.risks,
    unusual: said.unusual,
    actions: said.actions.map((a, i) => ({ ...a, when: WHEN_FOR[said.risks[i]?.level ?? "watch"] })),
    questions: Object.entries(QUESTIONS)
      .filter(([rule]) => raised.has(rule))
      .slice(0, 5)
      .map(([, ask]) => none(ask)),
    checks: said.checks,
  };
}
