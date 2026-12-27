"use client";
import Link from "./link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { addressFor, type Filters } from "@/lib/address";
import type { Block } from "@/lib/chart";
import { count, nairaChange, nairaShort } from "@/lib/money";
import { dayLong, dayShort } from "@/lib/time";
import { Scale } from "./scale";

const dates = (a: Block, b: Block) =>
  a.first === b.last ? dayLong(a.first) : `${dayShort(a.first)} to ${dayShort(b.last)}`;

/**
 * Inflows above the line and outflows below it, for each day. It is also the way to choose dates: pick a day, or
 * drag across several, and the register opens on them.
 */
export function DayBars({
  blocks,
  half = 84,
  filters = {},
}: {
  blocks: Block[];
  half?: number;
  /** The other filters to keep. Dates in here are shown as chosen. */ filters?: Partial<Filters>;
}) {
  const router = useRouter(),
    box = useRef<HTMLDivElement>(null),
    start = useRef<number | null>(null),
    moved = useRef(false),
    [on, setOn] = useState<number | null>(null),
    [drag, setDrag] = useState<[number, number] | null>(null),
    most = Math.max(1, ...blocks.flatMap((b) => [b.moneyIn, b.moneyOut])),
    size = (v: number) => (v ? Math.max(2, (half * v) / most) : 0),
    { from, to } = filters,
    chosen = !!(from || to),
    inside = (i: number) =>
      drag
        ? i >= Math.min(...drag) && i <= Math.max(...drag)
        : (!from || blocks[i].last >= from) && (!to || blocks[i].first <= to),
    active = drag ? null : on === null ? null : blocks[on],
    under = (x: number) => {
      const r = box.current!.getBoundingClientRect();
      return Math.min(blocks.length - 1, Math.max(0, Math.floor(((x - r.left) / r.width) * blocks.length)));
    },
    open = (a: number, b: number) => addressFor({ ...filters, from: blocks[a].first, to: blocks[b].last, page: 1 }),
    stop = () => {
      start.current = null;
      setDrag(null);
    };
  return (
    // A phone has no room for a margin, so there the scale is written above the bars and each day is wide enough to tap.
    <div className="max-sm:pt-5 sm:pl-[60px]">
      <div
        className="relative touch-pan-y select-none"
        ref={box}
        onPointerDown={(e) => {
          if (e.button) return;
          start.current = under(e.clientX);
          moved.current = false;
        }}
        onPointerMove={(e) => {
          const i = under(e.clientX);
          setOn(i);
          if (start.current === null || (i === start.current && !drag)) return;
          moved.current = true;
          box.current!.setPointerCapture(e.pointerId);
          setDrag([start.current, i]);
        }}
        onPointerUp={() => {
          if (drag) router.push(open(Math.min(...drag), Math.max(...drag)), { scroll: false });
          stop();
        }}
        onPointerCancel={stop}
        onPointerLeave={() => setOn(null)}
        // The end of a drag also counts as a click on whatever is under it, which must not open that day.
        onClickCapture={(e) => {
          if (moved.current) e.preventDefault();
          moved.current = false;
        }}
      >
        <span className="depth text-muted-foreground max-sm:-top-3 max-sm:left-0 sm:top-1.5 sm:right-full sm:pr-2">
          {nairaShort(most)}
        </span>
        <span className="depth right-full pr-2 text-muted-foreground max-sm:hidden" style={{ top: half * 2 - 4 }}>
          {nairaShort(most)}
        </span>
        <div className="flex" style={{ height: half * 2 + 2 }}>
          {blocks.map((b, i) => {
            const only = !!from && from === b.first && to === b.last;
            return (
              <Link
                key={b.first}
                href={only ? addressFor({ ...filters, from: null, to: null, page: 1 }) : open(i, i)}
                scroll={!chosen && filters.page === undefined}
                draggable={false}
                aria-current={only || undefined}
                aria-label={`${dates(b, b)}: ${nairaShort(b.moneyIn)} in, ${nairaShort(b.moneyOut)} out, ${count(b.count, "transaction")}`}
                className={`relative flex-1 ${(chosen || drag) && inside(i) ? "bg-accent" : on === i ? "bg-muted" : ""} ${(chosen || drag) && !inside(i) ? "opacity-35" : ""}`}
                onFocus={() => setOn(i)}
                onBlur={() => setOn(null)}
              >
                <span
                  className="absolute left-1/2 w-[62%] max-w-6 -translate-x-1/2 rounded-t-[4px] bg-water"
                  style={{ height: size(b.moneyIn), bottom: half + 2 }}
                />
                <span
                  className="absolute left-1/2 w-[62%] max-w-6 -translate-x-1/2 rounded-b-[4px] bg-buoy"
                  style={{ height: size(b.moneyOut), top: half + 2 }}
                />
              </Link>
            );
          })}
        </div>
        <span className="pointer-events-none absolute inset-x-0 h-px bg-input" style={{ top: half }} />
        {active && (
          <div
            className="num pointer-events-none absolute top-0 z-20 w-max rounded-lg bg-deep px-3 py-2.5 text-xs leading-snug text-white shadow-float"
            style={{
              left: `${((on! + 0.5) / blocks.length) * 100}%`,
              transform: `translateX(${on! / blocks.length > 0.5 ? "calc(-100% - 22px)" : "22px"})`,
            }}
          >
            <div className="text-deep-text">{dates(active, active)}</div>
            <div className="mt-1 grid grid-cols-[auto_auto] gap-x-4">
              <span>Inflows</span>
              <span className="text-right font-semibold">{nairaShort(active.moneyIn)}</span>
              <span>Outflows</span>
              <span className="text-right font-semibold">{nairaShort(active.moneyOut)}</span>
              <span>Net cash flow</span>
              <span className="text-right font-semibold">{nairaChange(active.moneyIn - active.moneyOut, true)}</span>
            </div>
            <div className="mt-1 text-deep-text">{count(active.count, "transaction")}</div>
          </div>
        )}
        {drag && (
          <div className="num pointer-events-none absolute -top-3 left-1/2 z-20 -translate-x-1/2 rounded-lg bg-deep px-3 py-1.5 text-xs font-semibold text-white shadow-float">
            {dates(blocks[Math.min(...drag)], blocks[Math.max(...drag)])}
          </div>
        )}
      </div>
      <Scale blocks={blocks} />
    </div>
  );
}
