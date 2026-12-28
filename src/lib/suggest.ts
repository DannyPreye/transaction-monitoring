import type { CompanyBooks } from "@/server/books";
import { nairaShort } from "./money";
import { dayOf, dayShort } from "./time";
import { shortName } from "./words";

/** Questions worth asking about these particular books. Each one comes from something that is really in them. */
export function suggestions(books: CompanyBooks[]): string[] {
  const active = books.filter((b) => b.entries.length),
    out: string[] = [];
  for (const b of active) {
    const low = b.entries.reduce((a, e) => (e.total < a.total ? e : a), b.entries[0]);
    if (low.total < b.limits.floor)
      out.push(`Why did ${shortName(b.name)} fall below its minimum on ${dayShort(dayOf(low.at))}?`);
  }
  if (active.length > 1) out.push("Which company is at more risk right now, and why?");
  for (const b of active) out.push(`Who does ${shortName(b.name)} pay the most?`);
  if (active[0]?.limits.large) out.push(`Show every payment above ${nairaShort(active[0].limits.large)}.`);
  if (active.length) out.push("Does money come in and leave again within minutes?");
  return out;
}

const ID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
/** What a question can be about on the page that is open, in words for whoever is on it. */
export function aboutPage(
  path: string,
  companies: { id: string; name: string }[],
): { say: string | null; questions: string[] } {
  const [, place, id] = new RegExp(`^/(alerts|transactions|companies)/(${ID})`).exec(path) ?? [];
  if (place === "alerts")
    return {
      say: "You can ask about “this alert”.",
      questions: ["Why was this alert raised?", "What should I check before I resolve this alert?"],
    };
  if (place === "transactions")
    return {
      say: "You can ask about “this payment”.",
      questions: ["Is this payment unusual for this company?", "What else went in or out on the same day?"],
    };
  const name = companies.find((c) => c.id === id)?.name;
  return name
    ? {
        say: `You can say “this company” for ${name}.`,
        questions: [
          "What needs attention at this company?",
          "How did this company’s cash change in the last few days?",
        ],
      }
    : { say: null, questions: [] };
}
