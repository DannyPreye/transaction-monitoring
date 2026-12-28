"use client";
import Link from "./link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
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
  /** For charts that add several companies together. */ company?: string;
};
/** Something worth pointing at on the chart. */
export type Flag = { at: number; total: Kobo; what: "large" | "refused"; text: string };

const FOCUS = "waterline:focus";
/** Lights transactions up on the charts, from anywhere else on the page. An empty list puts them out. */
export const lightUp = (ids: string[]) => window.dispatchEvent(new CustomEvent(FOCUS, { detail: ids }));

const DAY = {
  level: "var(--color-water)",
  water: "var(--color-water)",
  strength: [0.13, 0.34],
  dip: "var(--color-risk)",
  dipStrength: 0.32,
  grid: "var(--border)",
  zero: "var(--color-line-strong)",
  floor: "var(--foreground)",
  large: "var(--color-buoy)",
  refused: "var(--color-risk)",
  lit: "var(--foreground)",
  ring: "ring-white",
  text: "text-muted-foreground",
};
const NIGHT: typeof DAY = {
  level: "var(--color-water-night)",
  water: "var(--color-water-night)",
  strength: [0.2, 0.5],
  dip: "#ff7a5c",
  dipStrength: 0.75,
  grid: "rgb(255 255 255 / 0.1)",
  zero: "rgb(255 255 255 / 0.3)",
  floor: "#fff",
  large: "var(--color-buoy-night)",
  refused: "#e8492c",
  lit: "#fff",
  ring: "ring-deep",
  text: "text-deep-text",
};

type Props = {
  name: string;
  points: Point[];
  opening: Kobo;
  from: number;
  to: number;
  /** The minimum balance. Nothing is drawn for it when it is zero. */ floor?: Kobo;
  blocks: Block[];
  flags?: Flag[];
  height?: number;
  /** Transactions to mark from the start. */ lit?: string[];
  /** For the dark band at the top of a page. */ night?: boolean;
  /** Another chart below it has the same days, and shows them for both where there is room to line up. */ above?: boolean;
};

/**
 * The estimated balance as a water level. The dashed line is the minimum. Where the level drops under it, the gap is red. The
 * level moves in steps, because money does: nothing is smoothed.
 */
export function Waterline({
  name,
  points,
  opening,
  from,
  to,
  floor = 0,
  blocks,
  flags = [],
  height = 200,
  lit,
  night,
  above,
}: Props) {
  const router = useRouter(),
    look = night ? NIGHT : DAY,
    water = useId(),
    box = useRef<HTMLDivElement>(null),
    [on, setOn] = useState<number | null>(null),
    [touch, setTouch] = useState(false),
    [asked, setAsked] = useState<string[]>([]);
  useEffect(() => {
    const listen = (e: Event) => setAsked((e as CustomEvent<string[]>).detail);
    window.addEventListener(FOCUS, listen);
    return () => window.removeEventListener(FOCUS, listen);
  }, []);

  const { marks, x, y, level, area, dips } = useMemo(() => {
    const totals = [opening, ...points.map((p) => p.total)],
      ax = axis(Math.min(0, ...totals), Math.max(floor * 1.15, ...totals) * 1.02),
      x = (t: number) => (100 * (t - from)) / (to - from),
      y = (v: number) => (100 * (ax.to - v)) / (ax.to - ax.from);
    let level = `M0 ${y(opening)}`,
      dips = "",
      before = opening,
      left = 0;
    for (const p of points) {
      const at = x(p.at);
      if (before < floor) dips += `M${left} ${y(floor)}H${at}V${y(before)}H${left}Z`;
      level += `H${at}V${y(p.total)}`;
      [before, left] = [p.total, at];
    }
    return { marks: ax.marks, x, y, level, area: `${level}V${y(ax.from)}H0Z`, dips };
  }, [points, opening, from, to, floor]);

  const last = points.at(-1),
    active = on === null ? null : points[on],
    shown = new Set(asked.length ? asked : (lit ?? []));
  const nearest = (clientX: number) => {
    const r = box.current!.getBoundingClientRect(),
      t = from + ((clientX - r.left) / r.width) * (to - from);
    let best: number | null = null,
      gap = Infinity;
    points.forEach((p, i) => {
      const d = Math.abs(p.at - t);
      if (d < gap) [best, gap] = [i, d];
    });
    return best;
  };
  const say = (p: Point) =>
    `${momentShort(new Date(p.at))}. ${p.company ? `${p.company}. ` : ""}${p.reference}, ${naira(p.amount)} ${p.kind === "credit" ? "in from" : "out to"} ${p.who}. Estimated balance after: ${naira(p.total)}${floor && p.total < floor ? `, ${naira(floor - p.total)} below the minimum` : ""}.`;

  return (
    <div className="min-w-0 pl-[60px]">
      <div
        ref={box}
        className="sea relative cursor-pointer touch-pan-y"
        style={{ height }}
        tabIndex={points.length ? 0 : -1}
        role="group"
        aria-label={`Estimated balance, ${name}. Use the left and right arrow keys to move through its transactions, and Enter to open one.`}
        onPointerMove={(e) => {
          if (e.pointerType === "mouse") setTouch(false);
          setOn(nearest(e.clientX));
        }}
        onPointerDown={(e) => {
          if (e.pointerType === "mouse") return;
          // A finger covers the chart, so a tap shows the details and the way in, and opens nothing by itself.
          setTouch(true);
          if (!(e.target as HTMLElement).closest("a")) setOn(nearest(e.clientX));
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") setOn(null);
        }}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setOn(null);
        }}
        onClick={() => {
          if (!touch && active) router.push(`/transactions/${active.id}`);
        }}
        onKeyDown={(e) => {
          const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
          if (by) {
            e.preventDefault();
            setOn((i) =>
              Math.min(points.length - 1, Math.max(0, i === null ? (by > 0 ? 0 : points.length - 1) : i + by)),
            );
          } else if (e.key === "Enter" && active) router.push(`/transactions/${active.id}`);
          else if (e.key === "Escape") setOn(null);
        }}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <defs>
            <linearGradient id={water} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={look.water} stopOpacity={look.strength[0]} />
              <stop offset="1" stopColor={look.water} stopOpacity={look.strength[1]} />
            </linearGradient>
          </defs>
          {marks.map((m) => (
            <path
              key={m}
              d={`M0 ${y(m)}H100`}
              stroke={m === 0 ? look.zero : look.grid}
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <g className="tide">
            <path d={area} fill={`url(#${water})`} />
            <path d={dips} fill={look.dip} fillOpacity={look.dipStrength} />
            <path
              d={level}
              fill="none"
              stroke={look.level}
              strokeWidth="2"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </g>
          {floor > 0 && (
            <path
              d={`M0 ${y(floor)}H100`}
              stroke={look.floor}
              strokeWidth="1.5"
              strokeDasharray="6 4"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>
        {marks
          .filter((m) => !floor || Math.abs(y(m) - y(floor)) * height > 1500)
          .map((m) => (
            <span key={m} className={`depth right-full pr-2 ${look.text}`} style={{ top: `${y(m)}%` }}>
              {m === 0 ? "0" : nairaShort(m)}
            </span>
          ))}
        {floor > 0 && (
          <>
            <span className="depth right-full pr-3" style={{ top: `${y(floor)}%` }}>
              Min {nairaShort(floor)}
            </span>
            <span
              className={`pointer-events-none absolute z-1 -translate-1/2 rounded-full ${night ? "bg-deep" : "bg-card"}`}
              style={{ top: `${y(floor)}%`, left: 0 }}
            >
              <Mark size={16} />
            </span>
          </>
        )}
        {/* Where it stands now. It comes first, so that a failed payment just after it is not hidden. */}
        {last && !active && !shown.size && <Dot x={x(last.at)} y={y(last.total)} tone={look.level} ring={look.ring} />}
        {flags.map((f) => (
          <Dot
            key={f.text + f.at}
            x={x(f.at)}
            y={y(f.total)}
            tone={f.what === "refused" ? look.refused : look.large}
            ring={look.ring}
            cross={f.what === "refused"}
          />
        ))}
        {points
          .filter((p) => shown.has(p.id))
          .map((p) => (
            <Dot key={p.id} x={x(p.at)} y={y(p.total)} tone={look.lit} ring={look.ring} big />
          ))}
        {active && (
          <>
            <span
              className={`pointer-events-none absolute inset-y-0 w-px ${night ? "bg-white/50" : "bg-foreground/45"}`}
              style={{ left: `${x(active.at)}%` }}
            />
            <Dot x={x(active.at)} y={y(active.total)} tone={look.level} ring={look.ring} big />
            <div
              className={`absolute z-20 w-max max-w-[250px] rounded-lg px-3 py-2.5 text-xs leading-snug shadow-float ${night ? "bg-white text-foreground" : "bg-deep text-white"} ${touch ? "" : "pointer-events-none"}`}
              style={{
                left: `${x(active.at)}%`,
                top: -6,
                transform: `translateX(${x(active.at) > 55 ? "calc(-100% - 12px)" : "12px"})`,
              }}
            >
              <div className={`num ${night ? "text-muted-foreground" : "text-deep-text"}`}>
                {momentShort(new Date(active.at))}
                {active.company && `, ${active.company}`}
              </div>
              <div className="mt-0.5 text-meta font-semibold">
                {active.kind === "credit" ? "In from" : "Out to"} {active.who}
              </div>
              <div className="num">
                <span className="code">{active.reference}</span>, {naira(active.amount)}
              </div>
              <div className={`num mt-1 border-t pt-1 ${night ? "" : "border-white/20"}`}>
                Estimated balance after: {naira(active.total)}
              </div>
              {floor > 0 && active.total < floor && (
                <div className={`num font-semibold ${night ? "text-risk" : "text-risk-night"}`}>
                  {naira(floor - active.total)} below the minimum
                </div>
              )}
              {touch && (
                <Link href={`/transactions/${active.id}`} className="mt-2 inline-block py-1 font-semibold underline">
                  Open this transaction
                </Link>
              )}
            </div>
          </>
        )}
        <span className="sr-only" aria-live="polite">
          {active ? say(active) : ""}
        </span>
      </div>
      <div className={above ? "sm:hidden" : ""}>
        <Scale blocks={blocks} night={night} />
      </div>
    </div>
  );
}

type DotProps = { x: number; y: number; tone: string; ring: string; big?: boolean; cross?: boolean };
function Dot({ x, y, tone, ring, big, cross }: DotProps) {
  const size = big ? 13 : 11;
  return (
    <span
      className={`pointer-events-none absolute grid place-items-center rounded-full ring-2 ${ring}`}
      style={{
        left: `calc(${x}% - ${size / 2}px)`,
        top: `calc(${y}% - ${size / 2}px)`,
        width: size,
        height: size,
        background: tone,
      }}
    >
      {cross && (
        <svg width="8" height="8" viewBox="0 0 8 8" stroke="#fff" strokeWidth="1.6" aria-hidden>
          <path d="m2 2 4 4M6 2 2 6" />
        </svg>
      )}
    </span>
  );
}

/** What the shapes on the chart mean. */
export function Key({ night, floor, flags }: { night?: boolean; floor: boolean; flags: Flag[] }) {
  const look = night ? NIGHT : DAY,
    has = (w: Flag["what"]) => flags.some((f) => f.what === w);
  return (
    <ul className={`flex flex-wrap gap-x-5 gap-y-1.5 text-xs ${look.text}`}>
      <li className="flex items-center gap-1.5">
        <i className="h-0.5 w-4" style={{ background: look.level }} /> Estimated balance
      </li>
      {floor && (
        <li className="flex items-center gap-1.5">
          <i className="h-2.5 w-4 rounded-[2px]" style={{ background: look.dip, opacity: night ? 0.85 : 0.45 }} /> Below
          the minimum
        </li>
      )}
      {has("large") && (
        <li className="flex items-center gap-1.5">
          <i className="size-2.5 rounded-full" style={{ background: look.large }} /> Large outgoing transfer
        </li>
      )}
      {has("refused") && (
        <li className="flex items-center gap-1.5">
          <span className="relative size-[11px]">
            <Dot x={50} y={50} tone={look.refused} ring="ring-transparent" cross />
          </span>
          Failed payment
        </li>
      )}
    </ul>
  );
}
