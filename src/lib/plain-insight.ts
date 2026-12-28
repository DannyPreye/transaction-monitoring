import type { CompanyBooks } from "@/server/books";
import type { Names } from "./facts";
import { groupAlerts } from "./groups";
import type { Finding, Insight } from "./insight";
import { totals } from "./ledger";
import { naira, nairaChange } from "./money";
import { checkAll, ruleById, type Raised } from "./rules";
import { cashNow, lately, shortName, standing } from "./words";

const MOST = 6;
type Named = Raised & { rule: string; companyId: string; startedAt: Date; endedAt: Date };
/** What to do about each kind of alert, for when nobody has written anything better. */
const NEXT: Record<string, string> = {
  "failed-payment":
    "Ask the company what the failed payment was for, whether it will be tried again, and from what money.",
  "low-balance":
    "Ask for the payments planned for the next days, and agree what happens when the balance nears the minimum.",
  "pass-through": "Ask for the invoices behind a few of these pairs, and who stands at each end.",
  "large-payment": "Ask for the invoice or contract behind each large transfer.",
  "outflow-jump": "Ask what changed on those days, and whether it will go on.",
  "activity-jump": "Compare those days with the company’s orders and deliveries.",
  drain: "Ask what money is expected in, and when.",
  "income-fall": "Ask which customers paid less, and why.",
  "one-payee": "Ask for the contracts behind the largest group of payments, and what happens if that supplier stops.",
  "unlike-before": "Ask what this payment was for, and whether more of this size will follow.",
  "bank-gap": "Look for a missing notification around that time, or ask for a bank statement.",
};
const UNUSUAL = new Set(["pass-through", "outflow-jump", "activity-jump", "large-payment", "unlike-before"]);

/** A summary written by fixed rules, with no AI. It is there from the first import, and whenever AI is not. */
export function plainInsight(books: CompanyBooks[], names: Names): Insight {
  const active = books.filter((b) => b.entries.length),
    several = active.length > 1,
    of = (id: string) => (several ? `${shortName(active.find((b) => b.id === id)!.name)}: ` : ""),
    groups = groupAlerts(
      active.flatMap((b) =>
        checkAll(b).map((a): Named => ({ ...a, companyId: b.id, startedAt: a.from, endedAt: a.to })),
      ),
    ),
    refsOf = (list: Named[]) => {
      const b = active.find((x) => x.id === list[0].companyId)!,
        ids = new Set(list.flatMap((a) => a.ids)),
        refused = list[0].rule === "failed-payment" ? b.refused : [];
      return [...b.entries.filter((e) => ids.has(e.id)), ...refused].slice(-MOST).map((x) => names.nameOf(x.id));
    },
    finding = (g: (typeof groups)[number]): Finding => ({
      title: `${of(g.companyId)}${g.title}`,
      text: g.alerts.length > 1 ? `The newest: ${g.newest.why}` : g.newest.why,
      refs: refsOf(g.alerts),
    }),
    t = totals(active.flatMap((b) => b.entries)),
    // The company with the least room above its minimum comes first.
    tight = [...active].sort((a, b) => cashNow(a) - a.limits.floor - (cashNow(b) - b.limits.floor)),
    last = (b: CompanyBooks) => [names.nameOf(b.entries.at(-1)!.id)],
    actions = new Map(groups.map((g) => [`${g.companyId}:${NEXT[g.rule]}`, g]));
  return {
    // The page already says where the balance stands, so this starts with the most serious thing that happened.
    headline: groups.length
      ? { text: `${of(groups[0].companyId)}${groups[0].title}.`, refs: refsOf(groups[0].alerts).slice(-2) }
      : { text: standing(tight[0]), refs: last(tight[0]) },
    summary: [
      ...(groups.length ? [{ text: groups[0].newest.why, refs: [] }] : []),
      ...(groups.length ? tight : tight.slice(1)).slice(0, 2).map((b) => ({ text: standing(b), refs: last(b) })),
      {
        text: `Total inflows were ${naira(t.moneyIn)} and total outflows ${naira(t.moneyOut)}, so net cash flow was ${nairaChange(t.net)}.`,
        refs: [],
      },
    ],
    unusual: groups
      .filter((g) => UNUSUAL.has(g.rule))
      .slice(0, 4)
      .map(finding),
    risks: groups
      .filter((g) => !UNUSUAL.has(g.rule))
      .slice(0, 4)
      .map((g) => ({ ...finding(g), level: g.severity })),
    trend: tight.flatMap((b) => {
      const said = lately(b.days);
      return said ? [{ text: several ? `${shortName(b.name)}: ${said}` : said, refs: last(b) }] : [];
    }),
    actions: [...actions.values()].slice(0, 4).map((g) => ({
      title: `${of(g.companyId)}${ruleById(g.rule)?.name ?? g.title}`,
      text: NEXT[g.rule] ?? "Look at the transactions behind it.",
      refs: refsOf(g.alerts),
    })),
    checks: { claims: 0, figures: 0, references: 0, removed: [] },
  };
}
