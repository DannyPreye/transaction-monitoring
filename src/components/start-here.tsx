import type { Stage } from "@/server/practice";
import { Icon } from "./icons";
import { LinkButton, Panel } from "./parts";

/** The steps of the practice, beside a tank that fills up as they are done. */
export function StartHere({ stages }: { stages: Stage[] }) {
  const done = stages.filter((s) => s.done).length,
    next = stages.findIndex((s) => !s.done);
  return (
    <Panel
      title="Try the whole thing"
      note={
        done === stages.length
          ? "All done. Settings has a button to empty this workspace and start again."
          : `${done} of ${stages.length} done. Nothing here touches the real portfolio.`
      }
    >
      <div className="grid grid-cols-[14px_minmax(0,1fr)] gap-x-5">
        <div aria-hidden className="relative overflow-hidden rounded-sm bg-secondary">
          <div
            className="absolute inset-x-0 bottom-0 bg-water transition-[height] duration-700"
            style={{ height: `${(100 * done) / stages.length}%` }}
          />
        </div>
        <ol className="grid grid-cols-1 gap-4">
          {stages.map((s, i) => (
            <li key={s.title}>
              <div className="flex min-w-0 items-start gap-3">
                <span
                  className={`num mt-px grid size-6 shrink-0 place-items-center rounded-full border text-meta font-semibold ${s.done ? "border-good text-good" : i === next ? "border-foreground bg-foreground text-white" : "border-line-strong text-muted-foreground"}`}
                >
                  {s.done ? <Icon name="check" size={15} /> : i + 1}
                </span>
                <div className="min-w-0">
                  <div className={`font-semibold ${s.done ? "text-muted-foreground" : ""}`}>
                    {s.title}
                    {s.done && <span className="sr-only"> (done)</span>}
                  </div>
                  {!s.done && <p className="max-w-[70ch] text-meta text-muted-foreground">{s.text}</p>}
                  {i === next && (
                    <div className="mt-2.5 mb-1">
                      <LinkButton href={s.href}>{s.go}</LinkButton>
                    </div>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </Panel>
  );
}
