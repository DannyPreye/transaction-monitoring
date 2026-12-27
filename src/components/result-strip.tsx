import { LINE_RESULTS, RESULTS, type LineResult } from "@/lib/results";

/** One import as a thin bar: how much was new, and what became of the rest. */
export const ResultStrip = ({ counts, total }: { counts: Partial<Record<LineResult, number>>; total: number }) => (
  <div className="flex h-2.5 gap-0.5" aria-hidden>
    {LINE_RESULTS.map(
      (r) =>
        !!counts[r] && (
          <i
            key={r}
            className={`min-w-1 rounded-[2px] ${RESULTS[r].square}`}
            style={{ flexGrow: counts[r], flexBasis: 0 }}
            title={`${RESULTS[r].many}: ${counts[r]} of ${total}`}
          />
        ),
    )}
  </div>
);
