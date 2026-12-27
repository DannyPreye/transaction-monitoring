import type { Kobo } from "@/lib/money";

/**
 * Cash at a glance: how high the level stands against the minimum, which is the line a third of the way up.
 * The gauge is full at three times the minimum.
 */
export function Gauge({ total, floor, size = 38, dark }: { total: Kobo; floor: Kobo; size?: number; dark?: boolean }) {
  const low = total < floor,
    share = floor > 0 ? Math.min(1, Math.max(0.05, total / (floor * 3))) : total > 0 ? 1 : 0.05,
    h = 34;
  return (
    <svg width={(size * 24) / 38} height={size} viewBox="0 0 24 38" className="shrink-0" aria-hidden>
      <rect
        x="5"
        y="2"
        width="14"
        height={h}
        rx="3"
        fill={dark ? "rgb(255 255 255 / 0.12)" : "var(--color-water-wash)"}
      />
      <clipPath id="tube">
        <rect x="5" y="2" width="14" height={h} rx="3" />
      </clipPath>
      <rect
        x="5"
        y={2 + h * (1 - share)}
        width="14"
        height={h}
        clipPath="url(#tube)"
        fill={low ? "var(--color-risk)" : "var(--color-water)"}
      />
      <path d={`M0.5 ${2 + (h * 2) / 3}h23`} stroke={dark ? "#fff" : "var(--color-ink)"} strokeWidth="2" />
    </svg>
  );
}
