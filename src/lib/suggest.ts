import type { CompanyBooks } from "@/server/books";
import { nairaShort } from "./money";
import { dayOf, dayShort } from "./time";

const short = (name: string) => name.split(" ")[0];
/** Questions worth asking about these particular books. Each one comes from something that is really in them. */
export function suggestions(books: CompanyBooks[]): string[] {
  const active = books.filter((b) => b.entries.length),
    out: string[] = [];
  for (const b of active) {
    const low = b.entries.reduce((a, e) => (e.total < a.total ? e : a), b.entries[0]);
    if (low.total < b.limits.floor)
      out.push(`Why did ${short(b.name)} fall below its minimum on ${dayShort(dayOf(low.at))}?`);
  }
  if (active.length > 1) out.push("Which company is at more risk right now, and why?");
  for (const b of active) out.push(`Who does ${short(b.name)} pay the most?`);
  if (active[0]?.limits.large) out.push(`Show every payment above ${nairaShort(active[0].limits.large)}.`);
  if (active.length) out.push("Does money come in and leave again within minutes?");
  return out;
}
