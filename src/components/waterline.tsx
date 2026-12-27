"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { axis, type Block } from "@/lib/chart";
import { naira, nairaShort, type Direction, type Kobo } from "@/lib/money";
import { momentShort } from "@/lib/time";
import { Mark } from "./brand";
import { Scale } from "./scale";

export type Point = {
  id: string;
  at: number;
  reference: string;
  kind: Direction;
  amount: Kobo;
  who: string;
  total: Kobo;
};
/** Something worth pointing at on the chart. */
export type Flag = { at: number; total: Kobo; what: "large" | "refused"; text: string; href: string };

const FOCUS = "waterline:focus";
/** Lights transactions up on the chart, from anywhere else on the page. */
export const lightUp = (ids: string[]) => window.dispatchEvent(new CustomEvent(FOCUS, { detail: ids }));

/**
 * A company's cash as a water level. The dashed line is its minimum balance. Where the level drops under it, the gap
 * is red. The level moves in steps, because money does: nothing is smoothed.
 */
export function Waterline({
  name,
  points,
  opening,
  from,
  to,
  floor,
  blocks,
  flags = [],
  height = 200,
  lit = [],
}: {
  name: string;
  points: Point[];
  opening: Kobo;
  from: number;
  to: number;
  floor: Kobo;
  blocks: Block[];
  flags?: Flag[];
  height?: number;
  /** Transactions to mark from the start. */ lit?: string[];
}) {
  const router = useRouter(),
    box = useRef<HTMLDivElement>(null),
    [on, setOn] = useState<number | null>(null),
    [asked, setAsked] = useState<string[]>(lit);
  useEffect(() => {
    const listen = (e: Event) =>
      setAsked((e as CustomEvent<string[]>).detail.length ? (e as CustomEvent<string[]>).detail : lit);
    window.addEventListener(FOCUS, listen);
    return () => window.removeEventListener(FOCUS, listen);
  }, [lit]);

  const { marks, x, y, level, area, dips } = useMemo(() => {
    const totals = [opening, ...points.map((p) => p.total)],
      ax = axis(Math.min(0, ...totals), Math.max(floor * 1.15, ...totals) * 1.02),
      x = (t: number) => (100 * (t - from)) / (to - from),
      y = (v: number) => (100 * (ax.to - v)) / (ax.to - ax.from);
    let level = `M0 ${y(opening)}`,
      dips = "",
      before = opening,
      left = 0;
    const under = (l: number, r: number, v: Kobo) => {
      if (v < floor) dips += `M${l} ${y(floor)}H${r}V${y(v)}H${l}Z`;
    };
    for (const p of points) {
      const at = x(p.at);
      under(left, at, before);
      level += `H${at}V${y(p.total)}`;
      [before, left] = [p.total, at];
    }
    return { marks: ax.marks, x, y, level, area: `${level}V${y(ax.from)}H0Z`, dips };
  }, [points, opening, from, to, floor]);

  const last = points.at(-1),
    active = on === null ? null : points[on],
    shown = new Set(asked),
    move = (clientX: number) => {
      const r = box.current!.getBoundingClientRect(),
        t = from + ((clientX - r.left) / r.width) * (to - from);
      let best = -1,
        gap = Infinity;
      points.forEach((p, i) => {
        const d = Math.abs(p.at - t);
        if (d < gap) [best, gap] = [i, d];
      });
      setOn(best < 0 ? null : best);
    };
  const go = (p: Point) => router.push(`/transactions/${p.id}`);
  const say = (p: Point) =>
    `${momentShort(new Date(p.at))}. ${p.reference}, ${naira(p.amount)} ${p.kind === "credit" ? "in from" : "out to"} ${p.who}. Cash after: ${naira(p.total)}${p.total < floor ? `, ${naira(floor - p.total)} under the minimum` : ""}.`;

  return (
    <div className="min-w-0">
      <div className="pl-[46px]">
        <div
          ref={box}
          className="sea cursor-pointer"
          style={{ height }}
          tabIndex={points.length ? 0 : -1}
          role="group"
          aria-label={`Cash level of ${name}. Use the left and right arrow keys to move through its transactions, and Enter to open one.`}
          onPointerMove={(e) => move(e.clientX)}
          onPointerLeave={() => setOn(null)}
          onBlur={() => setOn(null)}
          onClick={() => active && go(active)}
          onKeyDown={(e) => {
            const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
            if (by) {
              e.preventDefault();
              setOn((i) =>
                Math.min(points.length - 1, Math.max(0, i === null ? (by > 0 ? 0 : points.length - 1) : i + by)),
              );
            } else if (e.key === "Enter" && active) go(active);
            else if (e.key === "Escape") setOn(null);
          }}
        >
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            <defs>
              <linearGradient id="water" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor="var(--color-water)" stopOpacity="0.13" />
                <stop offset="1" stopColor="var(--color-water)" stopOpacity="0.34" />
              </linearGradient>
            </defs>
            {marks.map((m) => (
              <path
                key={m}
                d={`M0 ${y(m)}H100`}
                stroke={m === 0 ? "var(--color-line-strong)" : "var(--color-line)"}
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            <g className="fill-in">
              <path d={area} fill="url(#water)" />
              <path d={dips} fill="var(--color-risk)" fillOpacity="0.32" />
              <path
                d={level}
                fill="none"
                stroke="var(--color-water)"
                strokeWidth="2"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            </g>
            {floor > 0 && (
              <path
                d={`M0 ${y(floor)}H100`}
                stroke="var(--color-ink)"
                strokeWidth="1.5"
                strokeDasharray="6 4"
                vectorEffect="non-scaling-stroke"
              />
            )}
          </svg>
          {marks.map((m) => (
            <span key={m} className="depth" style={{ top: `${y(m)}%`, left: -46, width: 44, textAlign: "right" }}>
              {m === 0 ? "0" : nairaShort(m)}
            </span>
          ))}
          {floor > 0 && (
            <span
              className="pointer-events-none absolute left-1.5 z-1 flex items-center gap-1 rounded-sm bg-white/90 px-1 py-[3px] text-[0.75rem] leading-none font-[620] whitespace-nowrap"
              style={{ top: `calc(${y(floor)}% + 4px)` }}
            >
              <Mark size={13} /> Minimum {nairaShort(floor)}
            </span>
          )}
          {points
            .filter((p) => shown.has(p.id))
            .map((p) => (
              <Dot key={p.id} x={x(p.at)} y={y(p.total)} tone="var(--color-ink)" />
            ))}
          {flags.map((f) => (
            <Dot
              key={f.href + f.at}
              x={x(f.at)}
              y={y(f.total)}
              tone={f.what === "refused" ? "var(--color-risk)" : "var(--color-buoy)"}
              cross={f.what === "refused"}
            />
          ))}
          {last && on === null && !shown.size && <Dot x={x(last.at)} y={y(last.total)} tone="var(--color-water)" />}
          {active && (
            <>
              <span
                className="pointer-events-none absolute inset-y-0 w-px bg-ink/45"
                style={{ left: `${x(active.at)}%` }}
              />
              <Dot x={x(active.at)} y={y(active.total)} tone="var(--color-water)" big />
              <div
                className="tip"
                style={{
                  left: `${x(active.at)}%`,
                  top: 0,
                  transform: `translate(${x(active.at) > 55 ? "calc(-100% - 12px)" : "12px"}, -6px)`,
                }}
              >
                <div className="num text-deep-text">{momentShort(new Date(active.at))}</div>
                <div className="mt-0.5 font-[640]">
                  {active.kind === "credit" ? "In from" : "Out to"} {active.who}
                </div>
                <div className="num">
                  <span className="ref">{active.reference}</span>, {naira(active.amount)}
                </div>
                <div className="num mt-1 border-t border-white/20 pt-1">Cash after: {naira(active.total)}</div>
                {active.total < floor && (
                  <div className="num font-[620] text-[#ffb39d]">{naira(floor - active.total)} under the minimum</div>
                )}
              </div>
            </>
          )}
          <span className="sr-only" aria-live="polite">
            {active ? say(active) : ""}
          </span>
        </div>
        <Scale blocks={blocks} />
      </div>
    </div>
  );
}

function Dot({ x, y, tone, big, cross }: { x: number; y: number; tone: string; big?: boolean; cross?: boolean }) {
  const size = big ? 13 : 10;
  return (
    <span
      className="pointer-events-none absolute grid place-items-center rounded-full ring-2 ring-white"
      style={{
        left: `calc(${x}% - ${size / 2}px)`,
        top: `calc(${y}% - ${size / 2}px)`,
        width: size,
        height: size,
        background: tone,
      }}
    >
      {cross && (
        <svg
          width="8"
          height="8"
          viewBox="0 0 8 8"
          stroke="#fff"
          strokeWidth="1.6"
          aria-hidden
          style={{ position: "static", width: 8, height: 8 }}
        >
          <path d="m2 2 4 4M6 2 2 6" />
        </svg>
      )}
    </span>
  );
}
