import Link from "next/link";
import { groupAlerts, RULE_ICONS } from "@/lib/groups";
import { count } from "@/lib/money";
import { dayOf, dayShort, whenShort } from "@/lib/time";
import type { AlertRow } from "@/server/view";
import { Icon } from "./icons";
import { Level, Nothing, Panel } from "./parts";

/** What a person should look at first: emails nobody could file, then open alerts, the most serious ones on top. */
export function Attention({
  alerts,
  held,
  nameOf,
  company,
  most = 7,
}: {
  alerts: AlertRow[];
  held: number;
  nameOf?: (companyId: string) => string;
  /** Set when these all belong to one company. */ company?: string;
  most?: number;
}) {
  const open = alerts.filter((a) => a.status !== "resolved"),
    groups = groupAlerts(open);
  return (
    <Panel title="Needs your attention" flush>
      <ul className="rows">
        {held > 0 && (
          <li className="relative flex items-start gap-3 px-5 py-3 hover:bg-muted">
            <Icon name="mail" className="mt-0.5 text-muted-foreground" />
            <Link href="/held" className="cover min-w-0 flex-1">
              <span className="block font-semibold">{count(held, "email")} waiting for a decision</span>
              <span className="text-meta text-muted-foreground">Not counted in any figure until you decide</span>
            </Link>
          </li>
        )}
        {groups.slice(0, most).map((g) => (
          <li key={g.key} className="relative flex items-start gap-3 px-5 py-3 hover:bg-muted">
            <Icon name={RULE_ICONS[g.rule] ?? "alert"} className="mt-0.5 text-muted-foreground" />
            <Link
              href={
                g.alerts.length === 1 ? `/alerts/${g.alerts[0].id}` : `/alerts?company=${g.companyId}#${g.rule}`
              }
              className="cover min-w-0 flex-1"
            >
              <span className="block leading-snug font-semibold">{g.title}</span>
              <span className="text-meta text-muted-foreground">
                {nameOf && `${nameOf(g.companyId)}, `}
                {g.alerts.length > 1
                  ? `${nameOf ? "latest" : "Latest"} on ${dayShort(dayOf(g.newest.startedAt))}`
                  : whenShort(g.newest.startedAt, g.newest.endedAt)}
              </span>
            </Link>
            <Level of={g.severity} />
          </li>
        ))}
        {!groups.length && !held && (
          <li>
            <Nothing icon="check" title="Nothing needs you right now">
              New alerts and doubtful emails show up here.
            </Nothing>
          </li>
        )}
        {alerts.length > 0 && (
          <li className="px-5 py-3">
            <Link href={company ? `/alerts?company=${company}` : "/alerts"} className="link">
              {groups.length > most ? `All ${count(open.length, "open alert")}` : "All alerts"}
            </Link>
          </li>
        )}
      </ul>
    </Panel>
  );
}
