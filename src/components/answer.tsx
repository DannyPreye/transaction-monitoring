import { count } from "@/lib/money";
import type { ShownAnswer } from "@/server/ai/shown";
import { Icon } from "./icons";
import Link from "./link";
import { Said } from "./said";

/** The words of an answer, with its lists as lists. */
export function Words({ a, large }: { a: ShownAnswer; large?: boolean }) {
  const blocks: { list: boolean; lines: string[] }[] = [];
  for (const line of a.answer.split("\n")) {
    const item = /^[-•*] +/.exec(line),
      list = !!item;
    if (blocks.at(-1)?.list === list && list) blocks.at(-1)!.lines.push(line.slice(item![0].length));
    else blocks.push({ list, lines: [list ? line.slice(item![0].length) : line] });
  }
  return (
    <div className={`grid max-w-[75ch] gap-3 leading-[1.75] ${large ? "text-[1.0625rem]" : ""}`}>
      {blocks.map((b, i) =>
        b.list ? (
          <ul key={i} className="grid gap-2">
            {b.lines.map((l, j) => (
              <li key={j} className="flex gap-3">
                <span aria-hidden className="mt-[0.7em] h-0.5 w-2.5 shrink-0 bg-line-strong" />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  <Said text={l} chips={a.chips} />
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p key={i} className="[overflow-wrap:anywhere]">
            <Said text={b.lines[0]} chips={a.chips} />
          </p>
        ),
      )}
    </div>
  );
}

/** What was looked up, each with a way to see the same thing. */
export const Steps = ({ a }: { a: ShownAnswer }) => (
  <div className="text-meta text-muted-foreground">
    <ul className="flex flex-wrap gap-x-5 gap-y-1.5">
      {a.steps.map((s, i) => (
        <li key={i} className="inline-flex items-start gap-1.5">
          <Icon name="search" size={14} className="mt-[3px]" />
          {s.href ? (
            <Link href={s.href} className="link">
              {s.say}
            </Link>
          ) : (
            s.say
          )}
        </li>
      ))}
    </ul>
    <p className="mt-2 flex items-start gap-1.5">
      <Icon name="shield" size={14} className="mt-[3px]" />
      <span className="min-w-0">
        {a.removed
          ? `${count(a.removed, "statement")} did not match what was looked up, so ${a.removed === 1 ? "it was" : "they were"} taken out.`
          : "Every figure here is one that was looked up."}{" "}
        The wording is AI’s own.
      </span>
    </p>
  </div>
);
