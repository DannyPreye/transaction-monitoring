import type { MailStep } from "@/lib/mailbox";
import { Icon } from "./icons";
import { Spinner } from "./ui/spinner";

/** Adds a step. One that only counts further takes the place of the last. */
export const stepped = (steps: MailStep[], s: MailStep) => [
  ...(steps.at(-1)?.say === s.say ? steps.slice(0, -1) : steps),
  s,
];

/** What is being done with a mailbox at this moment, and how far it is. */
export function MailSteps({ steps }: { steps: MailStep[] }) {
  return (
    <ol className="grid gap-2.5" aria-live="polite">
      {steps.map((s, i) => {
        const now = i === steps.length - 1;
        return (
          <li key={s.say} className={`flex items-start gap-3 ${now ? "font-medium" : "text-muted-foreground"}`}>
            {now ? (
              <Spinner className="mt-0.5 size-4.5 shrink-0 text-water" />
            ) : (
              <Icon name="check" className="mt-0.5 shrink-0 text-good" />
            )}
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              {s.say}
              {!!s.of && (
                <>
                  <span className="num font-normal text-muted-foreground">
                    {" "}
                    {s.n!.toLocaleString("en-US")} of {s.of.toLocaleString("en-US")}
                  </span>
                  <span className="mt-1.5 block h-1.5 overflow-hidden rounded-[2px] bg-secondary" aria-hidden>
                    <span
                      className="block h-full origin-left bg-water transition-transform duration-300"
                      style={{ transform: `scaleX(${s.n! / s.of})` }}
                    />
                  </span>
                </>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
