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
/** One thing that was looked up to answer a question. */
export type Step = { say: string; href?: string };
/** An answer, ready to show. References in the text are written as they are, and `refs` says where each one leads. */
export type Answer = {
  id: string;
  question: string;
  answer: string;
  refs: { id: string; reference: string }[];
  steps: Step[];
  removed: number;
  at: string;
};
