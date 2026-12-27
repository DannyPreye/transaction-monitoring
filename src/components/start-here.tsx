import type { Stage } from "@/server/practice";
import { Icon } from "./icons";
import { LinkButton, Panel } from "./parts";

const Mark = ({ s, i, next }: { s: Stage; i: number; next: number }) => (
  <span
    className={`num mt-px grid size-6 shrink-0 place-items-center rounded-full border text-meta font-semibold ${s.done ? "border-good text-good" : i === next ? "border-foreground bg-foreground text-white" : "border-line-strong text-muted-foreground"}`}
  >
    {s.done ? <Icon name="check" size={15} /> : i + 1}
  </span>
);
const Steps = ({ stages, next }: { stages: Stage[]; next: number }) => (
  <ol className="grid grid-cols-1 gap-4">
    {stages.map((s, i) => (
      <li key={s.title} className="flex min-w-0 items-start gap-3">
        <Mark s={s} i={i} next={next} />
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
      </li>
    ))}
  </ol>
);

/**
 * The way through the app, in a portfolio that is there to try things in. It takes up the page while the portfolio is
 * empty. After that it is one line that opens, so the figures come first.
 */
export function StartHere({ name, stages, own }: { name: string; stages: Stage[]; own: boolean }) {
  const done = stages.filter((s) => s.done).length,
    at = stages.findIndex((s) => !s.done),
    next = stages[at],
    end = own
      ? "Settings has a button to delete this portfolio."
      : "Settings has a button to empty it and start again.";
  if (!done)
    return (
      <Panel title={`${name} is empty and ready`} note="Nothing you do here touches any other portfolio">
        <Steps stages={stages} next={at} />
      </Panel>
    );
  return (
    <details className="group rounded-xl border bg-card">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 max-sm:px-4 [&::-webkit-details-marker]:hidden">
        <span className="flex gap-1" aria-hidden>
          {stages.map((s) => (
            <i key={s.title} className={`h-2 w-5 rounded-[2px] ${s.done ? "bg-water" : "bg-secondary"}`} />
          ))}
        </span>
        <span className="min-w-0 flex-1">
          <span className="font-semibold">{next ? `Next: ${next.title.toLowerCase()}` : "Every step is done"}</span>{" "}
          <span className="text-muted-foreground">{next ? `${done} of ${stages.length} steps done` : end}</span>
        </span>
        <span className="link inline-flex items-center gap-1">
          <span className="group-open:hidden">Show the steps</span>
          <span className="hidden group-open:inline">Hide the steps</span>
        </span>
      </summary>
      <div className="border-t px-5 py-5 max-sm:px-4">
        <Steps stages={stages} next={at} />
      </div>
    </details>
  );
}
