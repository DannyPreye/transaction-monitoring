"use client";
import { usePathname } from "next/navigation";
import { Dialog } from "radix-ui";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { count } from "@/lib/money";
import { aboutPage } from "@/lib/suggest";
import type { ShownAnswer } from "@/server/ai/shown";
import { Steps, Words } from "./answer";
import { ASK } from "./ask-here";
import { Icon } from "./icons";
import Link from "./link";
import { Alert, AlertDescription } from "./ui/alert";
import { Button } from "./ui/button";
import { useAsk } from "./use-ask";
import { Progress } from "./write-insight";

/** On a phone the chat takes the whole screen. */
const SMALL = "(max-width: 639.98px)";
const watch = (changed: () => void) => {
  const screen = window.matchMedia(SMALL);
  screen.addEventListener("change", changed);
  return () => screen.removeEventListener("change", changed);
};
const useSmall = () =>
  useSyncExternalStore(
    watch,
    () => window.matchMedia(SMALL).matches,
    () => false,
  );

/** One question and its answer. How it was found is folded away, except when something had to be taken out. */
const Turn = ({ a }: { a: ShownAnswer }) => (
  <li className="grid gap-3">
    <Question>{a.question}</Question>
    <div className="grid gap-2.5">
      <Words a={a} />
      <details open={a.removed > 0} className="group/how text-meta">
        <summary className="inline-flex min-h-7 cursor-pointer items-center gap-1.5 text-muted-foreground marker:content-none hover:text-foreground pointer-coarse:min-h-10 [&::-webkit-details-marker]:hidden">
          <Icon name="shield" size={14} />
          {a.steps.length ? `Checked against ${count(a.steps.length, "look-up")}` : "Checked against the records"}
          <Icon name="down" size={15} className="transition-transform group-open/how:rotate-180" />
        </summary>
        <div className="mt-1.5">
          <Steps a={a} />
        </div>
      </details>
    </div>
  </li>
);
const Question = ({ children }: { children: React.ReactNode }) => (
  <p className="max-w-[88%] justify-self-end rounded-lg rounded-br-sm bg-accent px-3.5 py-2 font-medium [overflow-wrap:anywhere]">
    <span className="sr-only">You asked: </span>
    {children}
  </p>
);

/**
 * Questions about the records, from every page. The conversation stays while people move around, and is still there
 * when the page is loaded again. The browser keeps only which answers were in it, never what they say.
 */
export function Chat({
  portfolio,
  companies,
  questions,
  on,
  ready,
  lead,
}: {
  portfolio: string;
  companies: { id: string; name: string }[];
  questions: string[];
  /** Whether AI is switched on. */ on: boolean;
  /** Whether there is anything to ask about. */ ready: boolean;
  lead: boolean;
}) {
  const path = usePathname(),
    small = useSmall(),
    [open, setOpen] = useState(false),
    [typed, setTyped] = useState(""),
    [news, setNews] = useState(false),
    { asked, steps, error, setError, answers, setAnswers, send } = useAsk(
      () => window.location.pathname + window.location.search,
    ),
    box = useRef<HTMLTextAreaElement>(null),
    end = useRef<HTMLDivElement>(null),
    shown = useRef(false),
    keep = `chat:${portfolio}`,
    here = aboutPage(path, companies),
    offers = [...new Set([...here.questions, ...questions])].slice(0, 4);

  // The conversation from before the page was loaded again.
  useEffect(() => {
    const ids: string[] = JSON.parse(sessionStorage.getItem(keep) ?? "[]");
    if (!ids.length) return;
    const stop = new AbortController();
    fetch(`/api/ask?${new URLSearchParams(ids.map((id) => ["id", id]))}`, { signal: stop.signal })
      .then((r) => (r.ok ? r.json() : []))
      .then((had: ShownAnswer[]) =>
        setAnswers((now) => [...had.filter((a) => !now.some((x) => x.id === a.id)), ...now]),
      )
      .catch(() => {
        // Asking still works without it.
      });
    return () => stop.abort();
  }, [keep, setAnswers]);
  useEffect(() => {
    if (answers.length) sessionStorage.setItem(keep, JSON.stringify(answers.slice(-20).map((a) => a.id)));
  }, [answers, keep]);
  useEffect(() => {
    shown.current = open;
    if (open) end.current?.scrollIntoView({ block: "end" });
  }, [open, answers, asked, steps, error]);

  const ask = async (question: string) => {
      if (asked || !on || !ready || !question.trim()) return;
      setTyped("");
      box.current?.focus();
      await send(question);
      if (!shown.current) setNews(true);
    },
    restart = () => {
      sessionStorage.removeItem(keep);
      setAnswers([]);
      setError(null);
      box.current?.focus();
    };
  // A button on the page, or the search box, asked something.
  const heard = useEffectEvent((e: Event) => {
    setOpen(true);
    setNews(false);
    void ask((e as CustomEvent<string>).detail);
  });
  useEffect(() => {
    const listen = (e: Event) => heard(e);
    window.addEventListener(ASK, listen);
    return () => window.removeEventListener(ASK, listen);
  }, []);

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setNews(false);
      }}
      modal={small}
    >
      <Dialog.Trigger
        className={`no-print fixed right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 inline-flex h-12 items-center gap-2 rounded-full bg-rose pr-5 pl-4 font-semibold text-white shadow-lg hover:bg-rose-dark lg:right-6 lg:bottom-6 ${open ? "invisible" : ""}`}
      >
        <Icon name="compass" size={21} />
        Ask AI
        {(news || asked) && (
          <span
            className={`absolute top-0 right-1 size-3.5 rounded-full border-2 border-white ${news ? "bg-marker" : "animate-pulse bg-foam"}`}
          >
            <span className="sr-only">{news ? ". The answer is ready" : ". Working on the answer"}</span>
          </span>
        )}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Content
          onInteractOutside={(e) => !small && e.preventDefault()}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            box.current?.focus();
          }}
          className="no-print fixed z-40 flex flex-col overflow-hidden bg-card text-card-foreground shadow-2xl duration-200 data-open:animate-in data-open:fade-in-0 data-open:slide-in-from-bottom-6 data-closed:animate-out data-closed:fade-out-0 max-sm:inset-0 sm:right-4 sm:bottom-[calc(4.75rem+env(safe-area-inset-bottom))] sm:h-[min(42rem,calc(100dvh-9.5rem))] sm:w-[26.5rem] sm:rounded-xl sm:border sm:border-line-strong lg:right-6 lg:bottom-6 lg:h-[min(44rem,calc(100dvh-3rem))]"
        >
          <header className="on-deep flex items-center gap-1 bg-deep py-2.5 pr-2 pl-4 text-white">
            <Icon name="compass" size={22} className="mr-2 shrink-0 text-rose-night" />
            <div className="min-w-0 flex-1">
              <Dialog.Title className="text-base leading-tight font-semibold">Ask about your records</Dialog.Title>
              <Dialog.Description className="text-meta text-deep-text">
                Every figure is checked first
              </Dialog.Description>
            </div>
            {answers.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="text-white hover:bg-white/10 hover:text-white"
                disabled={!!asked}
                onClick={restart}
              >
                Start again
              </Button>
            )}
            <Dialog.Close asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close the chat"
                className="text-white hover:bg-white/10 hover:text-white"
              >
                <Icon name="close" size={20} />
              </Button>
            </Dialog.Close>
          </header>
          <div
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4"
            onClick={(e) => {
              // On a phone the chat covers the page, so following a link has to close it.
              if (small && (e.target as HTMLElement).closest("a[href]")) setOpen(false);
            }}
          >
            {!answers.length && !asked && !error && (
              <div className="grid gap-4">
                {!on ? (
                  <p>AI is not switched on here. The search box in the menu still finds any transaction.</p>
                ) : !ready ? (
                  <p>
                    There is nothing to ask about yet.{" "}
                    {lead && (
                      <Link href="/import" className="link">
                        Import notifications
                      </Link>
                    )}
                    {lead ? ", then ask about them here." : "A monitoring lead imports the notifications."}
                  </p>
                ) : (
                  <>
                    <p>
                      Ask in your own words about balances, payments, counterparties and risk alerts. Answers come with
                      the transactions behind them. Nothing you ask here changes a record.
                    </p>
                    <ul className="grid gap-2">
                      {offers.map((q) => (
                        <li key={q}>
                          <button
                            type="button"
                            onClick={() => void ask(q)}
                            className="min-h-10 w-full rounded-lg border border-line-strong px-3.5 py-2 text-left hover:border-rose hover:bg-rose-wash pointer-coarse:min-h-11"
                          >
                            {q}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )}
            <div role="log" aria-label="Conversation">
              <ol className="grid grid-cols-1 gap-7">
                {answers.map((a) => (
                  <Turn key={a.id} a={a} />
                ))}
                {asked && (
                  <li className="grid gap-3">
                    <Question>{asked}</Question>
                    <Progress steps={["Reading the question", ...steps.map((s) => s.say)]} />
                  </li>
                )}
                {error && !asked && (
                  <li className="grid gap-3">
                    <Question>{error.question}</Question>
                    <Alert variant="destructive" role="alert">
                      <Icon name="alert" />
                      <AlertDescription>
                        <span className="font-medium">{error.says}</span>{" "}
                        <button type="button" className="link" onClick={() => void ask(error.question)}>
                          Try again
                        </button>
                      </AlertDescription>
                    </Alert>
                  </li>
                )}
              </ol>
            </div>
            <div ref={end} className="h-px" />
          </div>
          <form
            className="border-t p-3"
            onSubmit={(e) => {
              e.preventDefault();
              void ask(typed);
            }}
          >
            <div className="flex items-end gap-2 rounded-lg border border-input p-1.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
              <textarea
                ref={box}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void ask(typed);
                  }
                }}
                rows={1}
                maxLength={500}
                disabled={!on || !ready}
                aria-label="Your question"
                aria-describedby={here.say ? "chat-page" : undefined}
                placeholder={answers.length ? "Ask a follow-up" : "Ask a question"}
                className="field-sizing-content max-h-32 min-h-9 min-w-0 flex-1 resize-none bg-transparent px-2 py-1.5 text-base outline-none placeholder:text-faint pointer-coarse:min-h-11 pointer-coarse:py-2.5"
              />
              <Button
                type="submit"
                variant="ai"
                size="icon"
                aria-label="Send"
                disabled={!on || !ready || !!asked || !typed.trim()}
              >
                <Icon name="send" size={18} />
              </Button>
            </div>
            {here.say && on && ready && (
              <p id="chat-page" className="mt-2 px-1 text-meta text-muted-foreground [overflow-wrap:anywhere]">
                {here.say}
              </p>
            )}
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
