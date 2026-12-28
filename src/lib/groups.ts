import type { IconName } from "@/components/icons";
import { ruleById, type Severity } from "./rules";

export const RULE_ICONS: Record<string, IconName> = {
  "low-balance": "tide",
  "large-payment": "out",
  "failed-payment": "ban",
  "pass-through": "pass",
  "outflow-jump": "jump",
  "activity-jump": "jump",
  drain: "fall",
  "income-fall": "fall",
  "one-payee": "person",
  "unlike-before": "jump",
  "bank-gap": "scale",
};
/** How serious each level is. */
export const RANK: Record<Severity, number> = { critical: 2, high: 1, watch: 0 };
export type Groupable = {
  companyId: string;
  rule: string;
  severity: Severity;
  title: string;
  startedAt: Date;
  endedAt: Date;
  ongoing: boolean;
};
export type Group<T extends Groupable> = {
  key: string;
  companyId: string;
  rule: string;
  severity: Severity;
  title: string;
  /** The newest one of them. */ newest: T;
  alerts: T[];
};
/** Puts alerts of one kind for one company together, the most serious first. 22 dips are one thing to look at, not 22. */
export function groupAlerts<T extends Groupable>(alerts: T[]): Group<T>[] {
  return [...Map.groupBy(alerts, (a) => `${a.companyId}:${a.rule}`)]
    .map(([key, some]) => {
      const list = [...some].sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
      const severity = list.reduce<Severity>((a, x) => (RANK[x.severity] > RANK[a] ? x.severity : a), "watch");
      return {
        key,
        companyId: list[0].companyId,
        rule: list[0].rule,
        severity,
        title: list.length === 1 ? list[0].title : (ruleById(list[0].rule)?.many(list.length) ?? list[0].title),
        newest: list[0],
        alerts: list,
      };
    })
    .sort((a, b) => RANK[b.severity] - RANK[a.severity] || b.newest.startedAt.getTime() - a.newest.startedAt.getTime());
}
