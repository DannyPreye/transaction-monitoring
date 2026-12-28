import type { Known } from "@/lib/ai-check";
import { behindAlerts, entryLine, oneLine, own, type Names } from "@/lib/facts";
import { figuresIn } from "@/lib/figures";
import { LEVEL, STATUS } from "@/lib/words";
import type { CompanyBooks } from "../books";
import type { AlertRow } from "../view";

export type OpenPage = { text: string; known: Known };
/**
 * What somebody has on their screen while they ask, so that "this company", "this alert" and "this payment" mean
 * something. It looks only in the books and alerts it is given, which are the ones this person may see.
 */
export function openPage(path: string, books: CompanyBooks[], alerts: AlertRow[], names: Names): OpenPage | null {
  if (!path.startsWith("/") || !URL.canParse(path, "http://here")) return null;
  const { pathname, searchParams } = new URL(path, "http://here"),
    [, place, id] = pathname.split("/");
  if (place === "alerts" && id) {
    const a = alerts.find((x) => x.id === id),
      b = books.find((x) => x.id === a?.companyId);
    if (!a || !b) return null;
    const behind = behindAlerts(b, names)(a.key),
      head = `A risk alert of ${oneLine(b.name)}, which is what "this alert" and "this company" mean: [${LEVEL[a.severity].toLowerCase()}] ${oneLine(a.title)}. ${oneLine(a.why, 400)} (${a.facts.map((f) => `${f.label}: ${f.value}`).join("; ")}) Status: ${STATUS[a.status]}.`;
    return {
      text: [
        head,
        ...(behind.length ? ["The payments behind it:", ...behind.slice(-20).map(([, line]) => line)] : []),
      ].join("\n"),
      known: { refs: own(behind).refs, general: figuresIn(head) },
    };
  }
  if (place === "transactions" && id)
    for (const b of books) {
      const e = b.entries.find((x) => x.id === id);
      if (e)
        return {
          text: `A transaction of ${oneLine(b.name)}, which is what "this payment" and "this company" mean: reference | when | credit or debit | description | estimated balance after it\n${entryLine(e, names)}`,
          known: own([[names.nameOf(e.id), entryLine(e, names)]]),
        };
    }
  const asked = place === "companies" ? id : (searchParams.get("company") ?? searchParams.get("about")),
    b = books.find((x) => x.id === asked);
  return b
    ? {
        text: `The page of ${oneLine(b.name)}, which is what "this company", "they" and "here" mean. A question that names no company is about this one, unless it is plainly about all of them.`,
        known: { refs: new Map(), general: [] },
      }
    : null;
}
