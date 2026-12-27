"use client";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { find, type Match } from "@/server/find";
import { Icon } from "./icons";

/** One box for everything: a reference, a name or an amount opens the record, and anything else can be asked. */
export function Finder({ autoFocus, onGo }: { autoFocus?: boolean; onGo?: () => void }) {
  const router = useRouter(),
    id = useId(),
    box = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null),
    [typed, setTyped] = useState(""),
    [matches, setMatches] = useState<Match[]>([]),
    [open, setOpen] = useState(false),
    [at, setAt] = useState(0),
    text = typed.trim();

  useEffect(() => {
    if (text.length < 2) return;
    let old = false;
    const t = setTimeout(async () => {
      const found = await find(text).catch(() => []);
      if (!old) setMatches(found);
    }, 180);
    return () => {
      old = true;
      clearTimeout(t);
    };
  }, [text]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const busy = (e.target as HTMLElement).closest?.("input, textarea, select, [contenteditable]");
      if ((e.key === "/" && !busy) || (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", away);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", away);
    };
  }, []);

  const found = text.length < 2 ? [] : matches,
    rows: Match[] = text
      ? [
          ...found,
          {
            href: `/ask?q=${encodeURIComponent(text)}`,
            title: `Ask: “${text}”`,
            sub: "Answered from your records, with the transactions behind it",
            icon: "compass",
          },
        ]
      : [],
    // Something that reads like a question goes to the answer first.
    question = /\?$|^(?:which|what|why|how|who|when|where|is|are|did|does|show|compare|list)\b/i.test(text),
    pick = Math.min(at, rows.length - 1),
    go = (m: Match) => {
      setOpen(false);
      setTyped("");
      input.current?.blur();
      onGo?.();
      router.push(m.href);
    };
  return (
    <div className="finder" ref={box}>
      <Icon name="search" size={17} className="pointer-events-none absolute top-[10.5px] left-3 z-1 text-[#8fb0bd]" />
      <input
        ref={input}
        autoFocus={autoFocus}
        type="search"
        role="combobox"
        aria-expanded={open && rows.length > 0}
        aria-controls={`${id}-list`}
        aria-activedescendant={open && rows.length ? `${id}-${pick}` : undefined}
        aria-label="Find a transaction or ask a question"
        placeholder="Find or ask"
        autoComplete="off"
        value={typed}
        onChange={(e) => {
          setTyped(e.target.value);
          setOpen(true);
          setAt(0);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
          if (!rows.length) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setAt((pick + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length);
          }
          if (e.key === "Enter") go(at === 0 && question ? rows.at(-1)! : rows[pick]);
        }}
      />
      {open && rows.length > 0 && (
        <ul className="results rows" role="listbox" id={`${id}-list`} aria-label="Results">
          {rows.map((m, i) => (
            <li
              key={m.href}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === pick}
              onPointerEnter={() => setAt(i)}
              onClick={() => go(m)}
            >
              <Icon
                name={m.icon}
                size={18}
                className={
                  m.icon === "compass"
                    ? "text-rose"
                    : m.icon === "in"
                      ? "text-water"
                      : m.icon === "out"
                        ? "text-buoy"
                        : "text-soft"
                }
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-[600]">{m.title}</span>
                <span className="meta block truncate">{m.sub}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
