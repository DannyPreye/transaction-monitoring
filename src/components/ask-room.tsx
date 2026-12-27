"use client";
import Link from "./link";
import { useEffect, useRef, useState } from "react";
import type { Step } from "@/lib/insight";
import { count } from "@/lib/money";
import { follow } from "@/lib/steps";
import { momentShort } from "@/lib/time";
import type { ShownAnswer } from "@/server/ai/shown";
import { Icon } from "./icons";
import { Deep, Page } from "./page";
import { Said } from "./said";
import { Alert, AlertDescription } from "./ui/alert";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Waterline } from "./waterline";
import { Progress } from "./write-insight";

export type Chart = { id: string } & Omit<React.ComponentProps<typeof Waterline>, "height" | "night" | "lit">;

/** The words of an answer, with its lists as lists. */
function Words({ a, large }: { a: ShownAnswer; large?: boolean }) {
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
                <span className="min-w-0">
                  <Said text={l} chips={a.chips} />
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p key={i}>
            <Said text={b.lines[0]} chips={a.chips} />
          </p>
        ),
      )}
    </div>
  );
}
/** What was looked up, each with a way to see the same thing. */
const Steps = ({ a }: { a: ShownAnswer }) => (
  <div className="text-meta text-muted-foreground">
    <ul className="flex flex-wrap gap-x-5 gap-y-1.5">
      {a.steps.map((s, i) => (
        <li key={i} className="inline-flex items-center gap-1.5">
          <Icon name="search" size={14} />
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

/**
 * The AI page: a question box, and under it the insight into a company or the portfolio. An answer comes with its
 * transactions, marked on the chart beside the question.
 */
export function AskRoom({
  charts,
  questions,
  earlier,
  first,
  on,
  home,
  children,
}: {
  charts: Chart[];
  questions: string[];
  earlier: ShownAnswer[];
  /** Asked straight away: it came from the search box or an alert. */ first?: string;
  on: boolean;
  /** This page without a question in its address. */ home: string;
  /** The insight, under the answers. */ children?: React.ReactNode;
}) {
  const [typed, setTyped] = useState(""),
    [asked, setAsked] = useState<string | null>(null),
    [steps, setSteps] = useState<Step[]>([]),
    [error, setError] = useState<{ question: string; says: string } | null>(null),
    [answers, setAnswers] = useState<ShownAnswer[]>([]),
    box = useRef<HTMLTextAreaElement>(null),
    begun = useRef(false),
    latest = answers[0],
    cited = latest ? charts.filter((c) => c.points.some((p) => latest.refs.some((r) => r.id === p.id))) : [],
    shown = cited.slice(0, 2);

  const send = async (said: string) => {
    const question = said.trim();
    if (!question || asked) return;
    setTyped("");
    setError(null);
    setSteps([]);
    setAsked(question);
    try {
      const a = await follow<Step, ShownAnswer>("/api/ask", { question, follow: answers.length > 0 }, (s) =>
        setSteps((had) => [...had, s]),
      );
      setAnswers((had) => [a, ...had]);
    } catch (e) {
      setError({ question, says: (e as Error).message });
    }
    setAsked(null);
  };
  const begin = useRef(send);
  useEffect(() => {
    if (!first || begun.current) return;
    begun.current = true;
    // Without this, loading the page again would ask, and pay, again.
    window.history.replaceState(null, "", home);
    void begin.current(first);
  }, [first, home]);

  return (
    <>
      <Deep>
        <div className="grid grid-cols-1 items-start gap-x-10 gap-y-5 @5xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div>
            <h1>AI insights</h1>
            <p className="mt-2 max-w-[60ch] text-deep-text">
              AI explains what the recorded figures mean and suggests what to do. The app does the sums and checks every
              statement against the records.
            </p>
            <form
              className="mt-4 flex items-end gap-2 rounded-lg bg-card p-2 text-foreground focus-within:ring-3 focus-within:ring-foam"
              onSubmit={(e) => {
                e.preventDefault();
                void send(typed);
              }}
            >
              <textarea
                ref={box}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void send(typed);
                  }
                }}
                rows={1}
                maxLength={500}
                aria-label="Your question"
                placeholder={latest ? "Ask a follow-up, or something new" : "Ask a question about these companies"}
                className="field-sizing-content max-h-40 min-h-10 flex-1 resize-none bg-transparent px-2 py-2 text-base outline-none placeholder:text-faint"
              />
              <Button type="submit" variant="ai" disabled={!on || !!asked || !typed.trim()}>
                <Icon name="compass" />
                Ask
              </Button>
            </form>
            {!on && (
              <p className="mt-3 text-meta text-deep-text">
                AI is not switched on here. The search box in the menu still finds any transaction.
              </p>
            )}
          </div>
          <div className="grid grid-cols-1 gap-6">
            {!cited.length && !!questions.length && (
              <div>
                <h2 className="text-meta font-medium text-deep-text">Questions to start with</h2>
                <ul className="mt-2.5 flex flex-wrap gap-2">
                  {questions.map((q) => (
                    <li key={q}>
                      <button
                        type="button"
                        disabled={!on || !!asked}
                        onClick={() => void send(q)}
                        className="min-h-9 rounded-lg border border-deep-3 px-3 py-1.5 text-left text-meta text-deep-text hover:border-foam/60 hover:bg-white/8 hover:text-white disabled:cursor-not-allowed disabled:opacity-60 pointer-coarse:min-h-11"
                      >
                        {q}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {shown.map((c) => (
              <figure key={c.id} className="min-w-0">
                <figcaption className="mb-2 pl-[60px] text-meta text-deep-text">
                  <Link href={`/companies/${c.id}`} className="font-semibold text-white hover:underline">
                    {c.name}
                  </Link>
                  , with the transactions from the answer marked
                </figcaption>
                <Waterline {...c} height={shown.length > 1 ? 118 : 220} lit={latest?.refs.map((r) => r.id)} night />
              </figure>
            ))}
          </div>
        </div>
      </Deep>
      <Page>
        <div className="grid grid-cols-1 gap-4">
          {asked && (
            <Card className="gap-3 px-5 py-5">
              <h2 className="text-xl [overflow-wrap:anywhere]">{asked}</h2>
              <Progress steps={["Reading the question", ...steps.map((s) => s.say)]} />
            </Card>
          )}
          {error && (
            <Alert variant="destructive" role="alert">
              <Icon name="alert" />
              <AlertDescription>
                <span className="font-medium">{error.says}</span>{" "}
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    setTyped(error.question);
                    box.current?.focus();
                  }}
                >
                  Change the question
                </button>
              </AlertDescription>
            </Alert>
          )}
          {answers.map((a, i) => (
            <Card key={a.id} className="gap-4 px-5 py-5" aria-live={i ? undefined : "polite"}>
              <h2 className="text-xl [overflow-wrap:anywhere]">{a.question}</h2>
              <Words a={a} large={!i} />
              <div className="border-t pt-3.5">
                <Steps a={a} />
              </div>
            </Card>
          ))}
          {children}
          {earlier.length > 0 && (
            <section className="mt-3">
              <h2 className="mb-3">Questions you asked before</h2>
              <Card className="gap-0 py-0">
                <ul className="rows">
                  {earlier.map((a) => (
                    <li key={a.id}>
                      <details className="group/old">
                        <summary className="flex items-center gap-3 px-5 py-3.5 marker:content-none hover:bg-muted [&::-webkit-details-marker]:hidden">
                          <span className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">{a.question}</span>
                          <span className="num text-meta text-muted-foreground max-sm:hidden">{momentShort(a.at)}</span>
                          <Icon
                            name="down"
                            size={18}
                            className="text-muted-foreground transition-transform group-open/old:rotate-180"
                          />
                        </summary>
                        <div className="grid grid-cols-1 gap-4 px-5 pb-5">
                          <Words a={a} />
                          <Steps a={a} />
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              </Card>
            </section>
          )}
        </div>
      </Page>
    </>
  );
}
