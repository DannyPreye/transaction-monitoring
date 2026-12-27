import Link from "./link";
import { totals } from "@/lib/ledger";
import { bankCheck } from "@/lib/ledger";
import { count, naira, nairaChange } from "@/lib/money";
import { cashNow } from "@/lib/words";
import type { CompanyBooks } from "@/server/books";
import type { AlertRow } from "@/server/view";
import { Icon } from "./icons";
import { figureSize } from "./parts";

type Kpi = {
  label: string;
  value: React.ReactNode;
  note: React.ReactNode;
  /** The colour this figure has in the chart below. */ dot?: string;
  href: string;
};

/** The figures that matter most for one company, or for several together, in one row on the dark band. */
export function Kpis({ books, alerts, company }: { books: CompanyBooks[]; alerts: AlertRow[]; company?: string }) {
  const t = totals(books.flatMap((b) => b.entries)),
    checks = books.flatMap((b) => b.accounts.map((a) => bankCheck(b.entries.filter((e) => e.accountId === a.id)))),
    given = checks.reduce((a, c) => a + c.given, 0),
    agree = checks.reduce((a, c) => a + c.agree, 0),
    days = new Set(books.flatMap((b) => b.days.map((d) => d.day))).size,
    open = alerts.filter((a) => a.status !== "resolved"),
    serious = open.filter((a) => a.severity !== "watch").length,
    only = company ? `company=${company}` : "",
    list = (more: string) => `/transactions${only || more ? `?${[only, more].filter(Boolean).join("&")}` : ""}`,
    items: Kpi[] = [
      {
        label: "Estimated balance",
        value: naira(books.reduce((a, b) => a + cashNow(b), 0)),
        note: given ? (
          <span className={`flex items-start gap-1 ${agree === given ? "text-good-night" : "text-risk-night"}`}>
            <Icon name={agree === given ? "check" : "alert"} size={14} className="mt-[3px]" />
            <span>
              {agree === given ? `Matches all ${given}` : `Matches ${agree} of ${given}`} bank-reported balances
            </span>
          </span>
        ) : (
          "No bank-reported balance yet"
        ),
        href: "#accounts",
      },
      {
        label: "Total inflows",
        value: naira(t.moneyIn),
        note: count(t.countIn, "credit"),
        dot: "bg-water-night",
        href: list("type=credit"),
      },
      {
        label: "Total outflows",
        value: naira(t.moneyOut),
        note: count(t.countOut, "debit"),
        dot: "bg-buoy-night",
        href: list("type=debit"),
      },
      {
        label: "Net cash flow",
        value: nairaChange(t.net),
        note: t.net < 0 ? "Outflows are higher" : t.net > 0 ? "Inflows are higher" : "Even",
        href: "#trend",
      },
      {
        label: "Transaction volume",
        value: t.count.toLocaleString("en-US"),
        note: `over ${count(days, "day")}`,
        href: list(""),
      },
      {
        label: "Outstanding risk alerts",
        value: <span className={serious ? "text-risk-night" : ""}>{open.length.toLocaleString("en-US")}</span>,
        note: open.length ? `${serious} high or urgent` : "Nothing open",
        href: `/alerts${only ? `?${only}` : ""}`,
      },
    ];
  return (
    <dl className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-deep-3 bg-deep-3 @2xl:grid-cols-3 @5xl:grid-cols-6">
      {items.map((k) => (
        <div key={k.label} className="relative min-w-0 bg-deep-2 px-3.5 py-3.5 hover:bg-deep-3/70 @5xl:py-4">
          <dt className="flex items-center gap-1.5 text-xs font-medium text-deep-text">
            {k.dot && <i aria-hidden className={`size-2.5 shrink-0 rounded-[2px] ${k.dot}`} />}
            <Link href={k.href} className="cover">
              {k.label}
            </Link>
          </dt>
          <dd className={`fig mt-2 ${figureSize(typeof k.value === "string" ? k.value : "", true)}`}>{k.value}</dd>
          <dd className="mt-2 text-xs leading-snug text-deep-text">{k.note}</dd>
        </div>
      ))}
    </dl>
  );
}
