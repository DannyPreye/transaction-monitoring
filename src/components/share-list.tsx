import Link from "next/link";
import { addressFor } from "@/lib/address";
import { count, naira, percent } from "@/lib/money";
import type { Share } from "@/lib/shares";

/** Names or categories with what each came to. The bars share one scale, so they can be compared. */
export function ShareList({
  shares,
  type,
  company,
  most = 6,
}: {
  shares: Share[];
  type: "credit" | "debit";
  company: string;
  most?: number;
}) {
  if (!shares.length) return <p className="text-muted-foreground">Nothing yet.</p>;
  const shown = shares.slice(0, most),
    rest = shares.slice(most),
    top = Math.max(...shown.map((s) => s.percent));
  return (
    <>
      <ul className="grid grid-cols-1 gap-1">
        {shown.map((s) => (
          <li key={s.name} className="group relative -mx-2 rounded-md px-2 py-1.5 hover:bg-muted">
            <div className="flex items-baseline justify-between gap-3">
              <Link
                href={addressFor(
                  s.category
                    ? { company, category: s.category }
                    : { company, type, q: s.name === "no name given" ? "" : s.name },
                )}
                className="cover min-w-0 font-medium [overflow-wrap:anywhere]"
              >
                {s.name}
              </Link>
              <span className="num shrink-0">
                <span className="font-semibold">{naira(s.amount)}</span>{" "}
                <span className="inline-block w-12 text-right text-muted-foreground">{percent(s.percent)}</span>
              </span>
            </div>
            <div className="mt-1.5 h-1.5 rounded-r-[3px] bg-secondary">
              <div
                className={`h-full rounded-r-[3px] ${type === "credit" ? "bg-water" : "bg-buoy"}`}
                style={{ width: `${(100 * s.percent) / top}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
      {rest.length > 0 && (
        <p className="num mt-2.5 text-meta text-muted-foreground">
          {count(rest.length, "other")}: {naira(rest.reduce((a, s) => a + s.amount, 0))},{" "}
          {percent(rest.reduce((a, s) => a + s.percent, 0))}
        </p>
      )}
    </>
  );
}
