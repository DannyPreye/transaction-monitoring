/** One thing the AI says, with the references of the transactions that back it up. */
export type Claim = { text: string; refs: string[] };
export type Finding = Claim & { title: string };
export type Insight = {
  /** The most important thing, in one sentence. */ headline: Claim;
  summary: Claim[];
  unusual: Finding[];
  risks: (Finding & { level: "watch" | "high" | "critical" })[];
  trend: Claim[];
  actions: Finding[];
  /** How the answer did when it was checked against the records. */
  checks: { claims: number; figures: number; references: number; removed: string[] };
};
