import type { Block } from "@/lib/chart";

/** The black and white scale along the edge of a sea chart. Each block is one day. */
export function Scale({ blocks }: { blocks: Block[] }) {
  const every = Math.ceil(blocks.length / 12);
  return (
    <div aria-hidden>
      <div className="scale">
        {blocks.map((b) => (
          <i key={b.first} />
        ))}
      </div>
      <div className="mt-1.5 flex h-4 text-[0.75rem] leading-none text-soft">
        {blocks.map((b, i) => (
          <span key={b.first} className="relative flex-1">
            {i % every === 0 && (
              <span
                className={`num absolute left-1/2 -translate-x-1/2 ${blocks.length > 6 && (i / every) % 2 ? "max-sm:hidden" : ""}`}
              >
                {b.label}
              </span>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}
