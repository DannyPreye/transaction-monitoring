import "server-only";
import type { IconName } from "@/components/icons";
import { naira, nairaShort, parseAmount } from "@/lib/money";
import { typeName, who } from "@/lib/rules";
import { momentShort } from "@/lib/time";
import type { Viewer } from "./access";
import { cashNow } from "@/lib/words";
import { myBooks } from "./view";

export type Match = { href: string; title: string; sub: string; icon: IconName };

/** Looks through what this person may see, for the search box at the top. */
export async function find(v: Viewer, typed: string): Promise<Match[]> {
  const q = typed.trim().toLowerCase().slice(0, 100);
  if (q.length < 2) return [];
  const books = await myBooks(v),
    amount = parseAmount(q),
    want = amount.ok ? amount.kobo : null,
    out: Match[] = books
      .filter((b) => b.name.toLowerCase().includes(q))
      .map((b) => ({
        href: `/companies/${b.id}`,
        title: b.name,
        sub: `Estimated balance ${naira(cashNow(b))}`,
        icon: "building",
      }));
  const hits = books.flatMap((b) =>
    b.entries
      .filter((e) => e.reference.toLowerCase().includes(q) || who(e).toLowerCase().includes(q) || e.amount === want)
      .map((e) => ({ e, b, exact: e.reference.toLowerCase() === q })),
  );
  hits.sort((x, y) => Number(y.exact) - Number(x.exact) || y.e.at.getTime() - x.e.at.getTime());
  for (const { e, b } of hits.slice(0, 6))
    out.push({
      href: `/transactions/${e.id}`,
      title: `${e.reference}, ${typeName(e.kind).toLowerCase()} of ${nairaShort(e.amount)}`,
      sub: `${who(e)}, ${b.name}, ${momentShort(e.at)}`,
      icon: e.kind === "credit" ? "in" : "out",
    });
  if (hits.length > 6)
    out.push({
      href: `/transactions?q=${encodeURIComponent(typed.trim())}`,
      title: `All ${hits.length} matching transactions`,
      sub: "Open the full list",
      icon: "list",
    });
  return out;
}
