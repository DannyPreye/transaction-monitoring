import type { Known } from "@/lib/ai-check";
import { entryLine, oneLine, own, type Names } from "@/lib/facts";
import { figuresIn } from "@/lib/figures";
import { checkAll } from "@/lib/rules";
import { STATUS } from "@/lib/words";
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
    [, place, id] = pathname.split("/"),
    lines = (b: CompanyBooks, ids: string[]) =>
      b.entries
        .filter((e) => ids.includes(e.id))
        .map((e): [string, string] => [names.nameOf(e.id), entryLine(e, names)]);
  if (place === "alerts" && id) {
    const a = alerts.find((x) => x.id === id),
      b = books.find((x) => x.id === a?.companyId);
    if (!a || !b) return null;
    const behind = lines(b, checkAll(b).find((x) => x.key === a.key)?.ids ?? []),
      head = `A risk alert of ${oneLine(b.name)}, which is what "this alert" and "this company" mean: [${a.severity}] ${oneLine(a.title)}. ${oneLine(a.why, 400)} (${a.facts.map((f) => `${f.label}: ${f.value}`).join("; ")}) Status: ${STATUS[a.status]}.`;
    return {
      text: [head, ...(behind.length ? ["Its transactions:", ...behind.slice(-20).map(([, line]) => line)] : [])].join(
        "\n",
      ),
      known: { refs: own(behind).refs, general: figuresIn(head) },
    };
  }
  if (place === "transactions" && id)
    for (const b of books) {
      const [line] = lines(b, [id]);
      if (line)
        return {
          text: `A transaction of ${oneLine(b.name)}, which is what "this payment" and "this company" mean: reference | when | credit or debit | description | estimated balance after it\n${line[1]}`,
          known: { refs: own([line]).refs, general: [] },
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
