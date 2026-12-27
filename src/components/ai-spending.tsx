import type { Spending } from "@/server/ai/openrouter";
import { Facts, Panel } from "./parts";

const dollars = (n: number) => `$${n.toFixed(2)}`,
  /** "anthropic/claude-sonnet-5.6" is a name for machines. */
  model = (id: string) => id.split("/").at(-1)!;

/** What AI has cost against what it may cost, and what happens at the limit. */
export function AiSpending({ x }: { x: Spending }) {
  return (
    <Panel
      title="What AI costs"
      note={
        x.on
          ? "At the limit, AI stops. Figures, risk alerts and the rule-written summaries go on."
          : "AI is not switched on. Figures, risk alerts and the rule-written summaries work without it."
      }
    >
      <div
        role="meter"
        aria-label="Share of the AI budget used"
        aria-valuemin={0}
        aria-valuemax={x.may.total}
        aria-valuenow={Math.min(x.used.total, x.may.total)}
        aria-valuetext={`${dollars(x.used.total)} of ${dollars(x.may.total)}`}
        className="mb-3 h-2 overflow-hidden rounded-sm bg-secondary"
      >
        <div
          className="h-full rounded-r-[3px] bg-rose"
          style={{ width: `${Math.min(100, (100 * x.used.total) / (x.may.total || 1))}%` }}
        />
      </div>
      <Facts
        items={[
          ["Used so far", `${dollars(x.used.total)} of ${dollars(x.may.total)}`],
          ["In the last 24 hours", `${dollars(x.used.day)} of ${dollars(x.may.day)}`],
          ["Writes summaries", model(x.models.careful)],
          ["Answers questions", model(x.models.quick)],
        ]}
      />
      <p className="mt-3 text-meta text-muted-foreground">Every portfolio on this app shares the budget.</p>
    </Panel>
  );
}
