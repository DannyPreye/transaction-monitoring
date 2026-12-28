import Link from "./link";
import { groupAlerts, RULE_ICONS } from "@/lib/groups";
import { count } from "@/lib/money";
import { ruleById } from "@/lib/rules";
import { dayOf, dayShort, momentShort, whenShort } from "@/lib/time";
import type { AlertRow } from "@/server/view";
import { Icon } from "./icons";
import { Level, Nothing, Panel } from "./parts";

/** Risk alerts nobody has resolved, one line for each kind, the most serious first. */
export function Attention({
  alerts,
  held = 0,
  silent = [],
  nameOf,
  company,
  most = 6,
}: {
  alerts: AlertRow[];
  /** Notifications that wait for a decision. */ held?: number;
  /** Mailboxes that cannot be read, so new notifications may be missing. */ silent?: {
    address: string;
    since: Date;
  }[];
  nameOf?: (companyId: string) => string;
  /** Set when these all belong to one company. */ company?: string;
  most?: number;
}) {
  const open = alerts.filter((a) => a.status !== "resolved"),
    groups = groupAlerts(open);
  return (
    <Panel
      title="Outstanding risk alerts"
      note={open.length ? `${count(open.length, "alert")}, grouped by kind` : undefined}
      flush
    >
      <ul className="rows">
        {silent.map((m) => (
          <li
            key={m.address}
            className="relative flex items-start gap-3 bg-amber-wash/60 px-5 py-3 hover:bg-amber-wash"
          >
            <Icon name="mail" className="mt-0.5 text-amber" />
            <Link href="/import#mailboxes" className="cover min-w-0 flex-1">
              <span className="block font-semibold [overflow-wrap:anywhere]">{m.address} cannot be read</span>
              <span className="text-meta text-muted-foreground">
                Transactions may be missing since {momentShort(m.since)}
              </span>
            </Link>
          </li>
        ))}
        {held > 0 && (
          <li className="relative flex items-start gap-3 bg-amber-wash/60 px-5 py-3 hover:bg-amber-wash">
            <Icon name="inbox" className="mt-0.5 text-amber" />
            <Link href="/held" className="cover min-w-0 flex-1">
              <span className="block font-semibold">{count(held, "notification")} to review</span>
              <span className="text-meta text-muted-foreground">Not counted in any figure until you decide</span>
            </Link>
          </li>
        )}
        {groups.slice(0, most).map((g) => (
          <li key={g.key} className="relative flex items-start gap-3 px-5 py-2.5 hover:bg-muted">
            <Icon name={RULE_ICONS[g.rule] ?? "alert"} className="mt-0.5 text-muted-foreground" />
            <Link
              href={g.alerts.length === 1 ? `/alerts/${g.alerts[0].id}` : `/alerts?company=${g.companyId}#${g.rule}`}
              className="cover min-w-0 flex-1"
            >
              <span className="block leading-snug font-semibold">{ruleById(g.rule)?.name ?? g.title}</span>
              <span className="block text-meta leading-snug text-muted-foreground">
                {nameOf && `${nameOf(g.companyId)}: `}
                {g.title}
                {g.alerts.length > 1
                  ? `, latest ${dayShort(dayOf(g.newest.startedAt))}`
                  : `, ${whenShort(g.newest.startedAt, g.newest.endedAt)}`}
              </span>
            </Link>
            <Level of={g.severity} />
          </li>
        ))}
        {!groups.length && !held && !silent.length && (
          <li>
            <Nothing icon="check" title="No outstanding alerts">
              New ones show up here as soon as an import raises them.
            </Nothing>
          </li>
        )}
        {alerts.length > 0 && (
          <li className="px-5 py-3">
            <Link href={company ? `/alerts?company=${company}` : "/alerts"} className="link">
              {open.length ? `Review all ${count(open.length, "outstanding alert")}` : "See resolved alerts"}
            </Link>
          </li>
        )}
      </ul>
    </Panel>
  );
}
