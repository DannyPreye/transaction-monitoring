import type { CompanyBooks } from "@/server/books";
import { axis, blocks, edges } from "./chart";
import type { Day } from "./ledger";
import { nairaShort, type Kobo } from "./money";
import { isLarge } from "./rules";
import { startOf } from "./time";

/** What a chart of a balance needs. It is saved with the report, so an old report keeps its own chart. */
export type Balance = {
  from: number;
  to: number;
  opening: Kobo;
  /** The minimum. Zero when none is set. */ floor: Kobo;
  /** When each transaction was, and the balance after it. */ points: [at: number, total: Kobo][];
  marks: { at: number; total: Kobo; what: "large" | "failed" }[];
  /** Where each day, week or month begins. */ scale: [at: number, label: string][];
};
export type Flow = { label: string; moneyIn: Kobo; moneyOut: Kobo };

const MOST_POINTS = 1200,
  MOST_MARKS = 40;
/** Fewer points with the same outline: in each stretch of time, the lowest, the highest and the last are kept. */
function thin(points: Balance["points"]): Balance["points"] {
  if (points.length <= MOST_POINTS) return points;
  const size = Math.ceil(points.length / (MOST_POINTS / 3)),
    out: Balance["points"] = [];
  for (let i = 0; i < points.length; i += size) {
    const some = points.slice(i, i + size),
      low = some.reduce((a, p) => (p[1] < a[1] ? p : a)),
      high = some.reduce((a, p) => (p[1] > a[1] ? p : a));
    out.push(...some.filter((p, at) => p === low || p === high || at === some.length - 1));
  }
  return out;
}
export function balanceOf(b: CompanyBooks): Balance {
  const large = b.entries
    .filter((e) => isLarge(e, b.limits))
    .sort((x, y) => y.amount - x.amount)
    .slice(0, MOST_MARKS);
  return {
    ...edges(b.days),
    opening: b.opening,
    floor: b.limits.floor,
    points: thin(b.entries.map((e) => [e.at.getTime(), e.total])),
    marks: [
      ...large.map((e) => ({ at: e.at.getTime(), total: e.total, what: "large" as const })),
      ...b.refused.slice(-MOST_MARKS).map((f) => ({
        at: f.at.getTime(),
        total: b.entries.findLast((e) => e.at <= f.at)?.total ?? b.opening,
        what: "failed" as const,
      })),
    ],
    scale: blocks(b.days).map((x) => [startOf(x.first).getTime(), x.label]),
  };
}
export const flowsOf = (days: Day[]): Flow[] =>
  blocks(days).map(({ label, moneyIn, moneyOut }) => ({ label, moneyIn, moneyOut }));

/** The balance over time as 80 numbers from 0 to 1, every company added together. */
export function waveOf(books: CompanyBooks[], steps = 80): number[] {
  const from = Math.min(...books.map((b) => edges(b.days).from)),
    to = Math.max(...books.map((b) => edges(b.days).to)),
    at = new Array<number>(books.length).fill(0),
    list = Array.from({ length: steps }, (_, i) => {
      const t = from + ((i + 1) * (to - from)) / steps;
      return books.reduce((sum, b, n) => {
        while (at[n] < b.entries.length && b.entries[at[n]].at.getTime() <= t) at[n]++;
        return sum + (at[n] ? b.entries[at[n] - 1].total : b.opening);
      }, 0);
    }),
    low = Math.min(0, ...list),
    high = Math.max(...list, low + 1);
  return list.map((v) => Math.round((1000 * (v - low)) / (high - low)) / 1000);
}

/* ---- Charts as plain shapes, so the page and the PDF show the same picture ---- */
export type Ink = "text" | "quiet" | "line" | "axis" | "water" | "buoy" | "risk" | "paper";
export type Shape =
  | { path: string; fill?: Ink; line?: Ink; width?: number; dash?: [number, number]; alpha?: number }
  | { text: string; x: number; y: number; size: number; ink: Ink; align?: "middle" | "right"; strong?: boolean };
export type Drawing = { width: number; height: number; shapes: Shape[] };

const n = (v: number) => Math.round(v * 100) / 100,
  dot = (x: number, y: number, r: number) =>
    `M${n(x - r)} ${n(y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`,
  box = (x: number, y: number, w: number, h: number) => `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}Z`,
  SMALL = 7.5,
  /** Near enough to tell whether two labels would touch. */
  wide = (text: string, size = SMALL) => text.length * size * 0.5;

type Key = { label: string; ink: Ink; as: "line" | "dash" | "area" | "dot" };
/** What the shapes mean, in one or more lines above the chart. Gives back where the chart may start. */
function legend(keys: Key[], width: number): { shapes: Shape[]; top: number } {
  const shapes: Shape[] = [];
  let [x, y] = [0, 6];
  for (const k of keys) {
    const size = 15 + wide(k.label, 8) + 14;
    if (x && x + size - 14 > width) [x, y] = [0, y + 13];
    if (k.as === "dot") shapes.push({ path: dot(x + 5, y, 3), fill: k.ink });
    else if (k.as === "area")
      shapes.push({ path: box(x, y - 3.5, 10, 7), fill: k.ink, alpha: k.ink === "risk" ? 0.4 : 1 });
    else shapes.push({ path: `M${x} ${y}h10`, line: k.ink, width: 1.4, dash: k.as === "dash" ? [3, 2] : undefined });
    shapes.push({ text: k.label, x: x + 15, y: y + 2.8, size: 8, ink: "quiet" });
    x += size;
  }
  return { shapes, top: y + 14 };
}

const LEFT = 42,
  FOOT = 15;
type Frame = { top: number; bottom: number; y: (v: Kobo) => number; shapes: Shape[] };
/** The lines across a chart with an amount beside each. */
function frame(low: Kobo, high: Kobo, top: number, width: number, height: number, floor = 0): Frame {
  const ax = axis(low, high),
    bottom = height - FOOT,
    y = (v: Kobo) => bottom - ((bottom - top) * (v - ax.from)) / (ax.to - ax.from);
  return {
    top,
    bottom,
    y,
    shapes: ax.marks.flatMap((m): Shape[] => [
      { path: `M${LEFT} ${n(y(m))}H${width}`, line: m === 0 ? "axis" : "line", width: 0.5 },
      ...(floor && Math.abs(y(m) - y(floor)) < 9
        ? []
        : [
            {
              text: m === 0 ? "0" : nairaShort(m),
              x: LEFT - 6,
              y: n(y(m)) + 2.6,
              size: SMALL,
              ink: "quiet" as const,
              align: "right" as const,
            },
          ]),
    ]),
  };
}
/** Labels along the bottom: as many as fit without touching. */
function along(labels: { x: number; text: string }[], y: number, width: number): Shape[] {
  const out: Shape[] = [];
  let free = -Infinity;
  for (const { x, text } of labels) {
    const half = wide(text) / 2;
    if (x - half < free || x + half > width + 2) continue;
    out.push({ text, x: n(x), y, size: SMALL, ink: "quiet", align: "middle" });
    free = x + half + 5;
  }
  return out;
}

/** The estimated balance as a water level, in steps because money moves in steps. Below the minimum it is red. */
export function balanceDrawing(b: Balance, width: number, height = 170): Drawing {
  const has = (what: "large" | "failed") => b.marks.some((m) => m.what === what),
    under = b.floor > 0 && (b.opening < b.floor || b.points.some((p) => p[1] < b.floor)),
    keys: Key[] = [
      { label: "Estimated balance", ink: "water", as: "line" },
      ...(b.floor ? [{ label: "Minimum", ink: "text", as: "dash" } as const] : []),
      ...(under ? [{ label: "Below the minimum", ink: "risk", as: "area" } as const] : []),
      ...(has("large") ? [{ label: "Large outgoing transfer", ink: "buoy", as: "dot" } as const] : []),
      ...(has("failed") ? [{ label: "Failed payment", ink: "risk", as: "dot" } as const] : []),
    ],
    key = legend(keys, width),
    all = [b.opening, ...b.points.map((p) => p[1])],
    f = frame(Math.min(0, ...all), Math.max(b.floor * 1.15, ...all) * 1.02, key.top, width, height, b.floor),
    x = (t: number) => LEFT + ((width - LEFT) * (t - b.from)) / (b.to - b.from);
  let level = `M${LEFT} ${n(f.y(b.opening))}`,
    dips = "",
    before = b.opening,
    left = LEFT;
  for (const [t, total] of b.points) {
    const at = n(x(t));
    if (before < b.floor) dips += `M${left} ${n(f.y(b.floor))}H${at}V${n(f.y(before))}H${left}Z`;
    level += `H${at}V${n(f.y(total))}`;
    [before, left] = [total, at];
  }
  const middle = (i: number) => (x(b.scale[i][0]) + x(b.scale[i + 1]?.[0] ?? b.to)) / 2;
  return {
    width,
    height,
    shapes: [
      ...key.shapes,
      ...f.shapes,
      { path: `${level}V${n(f.bottom)}H${LEFT}Z`, fill: "water", alpha: 0.16 },
      ...(dips ? [{ path: dips, fill: "risk" as const, alpha: 0.4 }] : []),
      { path: level, line: "water", width: 1.3 },
      ...(b.floor
        ? ([
            {
              path: `M${LEFT} ${n(f.y(b.floor))}H${width}`,
              line: "text",
              width: 0.9,
              dash: [3.5, 2.5],
            },
            {
              text: `Min ${nairaShort(b.floor)}`,
              x: LEFT - 6,
              y: n(f.y(b.floor)) + 2.6,
              size: SMALL,
              ink: "text",
              align: "right",
              strong: true,
            },
          ] satisfies Shape[])
        : []),
      ...b.marks.flatMap((m): Shape[] => [
        { path: dot(x(m.at), f.y(m.total), 4), fill: "paper" },
        { path: dot(x(m.at), f.y(m.total), 3), fill: m.what === "large" ? "buoy" : "risk" },
      ]),
      ...along(
        b.scale.map(([, text], i) => ({ x: middle(i), text })),
        height - 3,
        width,
      ),
    ],
  };
}

/** Two bars for each day, week or month: what came in and what went out. */
export function flowDrawing(flows: Flow[], width: number, height = 160): Drawing {
  const key = legend(
      [
        { label: "Inflows", ink: "water", as: "area" },
        { label: "Outflows", ink: "buoy", as: "area" },
      ],
      width,
    ),
    f = frame(0, Math.max(1, ...flows.flatMap((x) => [x.moneyIn, x.moneyOut])), key.top, width, height),
    each = (width - LEFT) / Math.max(1, flows.length),
    bar = Math.min(16, each * 0.36),
    at = (i: number) => LEFT + each * (i + 0.5),
    up = (from: number, v: Kobo): string[] => (v ? [box(from, f.y(v), bar, f.bottom - f.y(v))] : []),
    into = flows.flatMap((x, i) => up(at(i) - bar - 0.75, x.moneyIn)),
    out = flows.flatMap((x, i) => up(at(i) + 0.75, x.moneyOut));
  return {
    width,
    height,
    shapes: [
      ...key.shapes,
      ...f.shapes,
      ...(into.length ? [{ path: into.join(""), fill: "water" as const }] : []),
      ...(out.length ? [{ path: out.join(""), fill: "buoy" as const }] : []),
      ...along(
        flows.map((x, i) => ({ x: at(i), text: x.label })),
        height - 3,
        width,
      ),
    ],
  };
}
