/**
 * The load line painted on a ship's side: a circle with a line through it. If the water covers the line, the ship is
 * too low. Here the line is a company's minimum balance.
 */
export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden>
      <path d="M5.6 14a8.4 8.4 0 0 0 16.8 0z" fill="var(--color-water)" />
      <circle cx="14" cy="14" r="8.4" stroke="currentColor" strokeWidth="2.6" />
      <path d="M1.5 14h25" stroke="currentColor" strokeWidth="2.6" />
    </svg>
  );
}
export function Brand({ short }: { /** Only the mark, where the menu is folded. */ short?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <Mark />
      {!short && <span className="text-[1.1875rem] font-[680] tracking-[-0.02em]">Waterline</span>}
    </span>
  );
}
