"use client";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { Match } from "@/server/find";
import { askHere } from "./ask-here";
import { Icon, type IconName } from "./icons";
import { Command, CommandDialog, CommandGroup, CommandInput, CommandItem, CommandList } from "./ui/command";

type Page = { href: string; label: string; icon: IconName };
const TONES: Partial<Record<IconName, string>> = { in: "text-water", out: "text-buoy", compass: "text-rose" };
const isQuestion = (t: string) =>
  /\?$|^(?:which|what|why|how|who|when|where|is|are|did|does|show|compare|list|explain)\b/i.test(t);

const Opener = createContext<() => void>(() => {});
/** Opens the search box, from any button. */
export const usePalette = () => useContext(Opener);

/**
 * One box for everything. A reference, a name or an amount opens the record, a page name goes there, and anything else
 * can be asked as a question. There is one of it, and every search button opens it.
 */
export function PaletteProvider({
  pages,
  questions,
  children,
}: {
  pages: Page[];
  questions: string[];
  children: React.ReactNode;
}) {
  const router = useRouter(),
    [open, setOpen] = useState(false),
    [typed, setTyped] = useState(""),
    [found, setFound] = useState<{ for: string; matches: Match[] }>({ for: "", matches: [] }),
    text = typed.trim(),
    looking = text.length > 1 && found.for !== text && !isQuestion(text),
    hurry = useRef<string | null>(null);

  useEffect(() => {
    if (text.length < 2) return;
    const stop = new AbortController(),
      wait = setTimeout(async () => {
        try {
          const r = await fetch(`/api/find?q=${encodeURIComponent(text)}`, { signal: stop.signal });
          const matches: Match[] = r.ok ? await r.json() : [];
          setFound({ for: text, matches });
          // Enter was pressed before the answer came, so go straight there.
          if (hurry.current === text && matches[0]) {
            setOpen(false);
            setTyped("");
            router.push(matches[0].href);
          }
        } catch {
          // A newer search took over, or the connection dropped. Pages and questions still work.
        }
      }, 140);
    return () => {
      clearTimeout(wait);
      stop.abort();
    };
  }, [text, router]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const busy = (e.target as HTMLElement).closest?.("input, textarea, select, [contenteditable]");
      if ((e.key === "/" && !busy) || (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        setOpen(true);
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);

  const go = (href: string) => {
      setOpen(false);
      setTyped("");
      router.push(href);
    },
    ask = (q: string) => {
      setOpen(false);
      setTyped("");
      askHere(q);
    },
    records = text.length < 2 ? [] : found.matches,
    places = pages.filter((p) => !text || p.label.toLowerCase().includes(text.toLowerCase()));
  const Ask = text && (
    <CommandGroup heading="Ask">
      <CommandItem value="ask" onSelect={() => ask(text)}>
        <Icon name="compass" className="text-rose" />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">“{text}”</span>
          <span className="block text-xs text-muted-foreground">
            Answered from your records, with the transactions behind it
          </span>
        </span>
      </CommandItem>
    </CommandGroup>
  );
  return (
    <Opener value={() => setOpen(true)}>
      {children}
      <CommandDialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) setTyped("");
        }}
        title="Find or ask"
        description="Type a reference, a name, an amount or a question"
      >
        <Command
          shouldFilter={false}
          loop
          onKeyDown={(e) => {
            // Without this, a reference typed quickly would go to AI as a question.
            if (e.key !== "Enter" || !looking) return;
            e.preventDefault();
            hurry.current = text;
          }}
        >
          <CommandInput value={typed} onValueChange={setTyped} placeholder="A reference, name, amount or question" />
          <CommandList className="p-1.5">
            {isQuestion(text) && Ask}
            {records.length > 0 && (
              <CommandGroup heading="Records">
                {records.map((m) => (
                  <CommandItem key={m.href} value={m.href} disabled={looking} onSelect={() => go(m.href)}>
                    <Icon name={m.icon} className={TONES[m.icon] ?? "text-muted-foreground"} />
                    <span className="min-w-0 flex-1">
                      <span className="num block truncate font-medium">{m.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">{m.sub}</span>
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {looking && !records.length && <p className="px-3 py-2.5 text-muted-foreground">Looking…</p>}
            {!isQuestion(text) && !looking && Ask}
            {!text && questions.length > 0 && (
              <CommandGroup heading="Try asking">
                {questions.map((q) => (
                  <CommandItem key={q} value={q} onSelect={() => ask(q)}>
                    <Icon name="compass" className="text-rose" />
                    {q}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {places.length > 0 && (
              <CommandGroup heading="Go to">
                {places.map((p) => (
                  <CommandItem key={p.href} value={p.href} onSelect={() => go(p.href)}>
                    <Icon name={p.icon} className="text-muted-foreground" />
                    {p.label}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </CommandDialog>
    </Opener>
  );
}
