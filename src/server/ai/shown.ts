import "server-only";
import type { Chips } from "@/components/said";
import { getDb } from "@/db";
import { namesFor, type Names } from "@/lib/facts";
import type { Answer, Insight } from "@/lib/insight";
import { plainInsight } from "@/lib/plain-insight";
import { who } from "@/lib/rules";
import type { Viewer } from "../access";
import type { CompanyBooks } from "../books";
import { chip, type AlertRow } from "../view";
import { savedInsight } from "./insight";
import { aiOn } from "./openrouter";

/** Links for these references. Ones that are gone, or belong to someone else, get none. */
function chipsFor(wanted: string[], names: Names, alerts: AlertRow[]): Chips {
  const out: Chips = {};
  for (const name of new Set(wanted)) {
    const x = names.byName.get(name);
    if (x?.entry) out[name] = { ...chip(x.entry), reference: name };
    if (x?.refused) {
      const f = x.refused,
        a = alerts.find((a) => a.companyId === x.companyId && a.key === `failed:${f.accountId}:${f.reference}`);
      out[name] = {
        id: f.id,
        reference: name,
        kind: "debit",
        amount: f.amount,
        who: who(f),
        at: f.at.getTime(),
        total: 0,
        refused: a ? `/alerts/${a.id}` : "/alerts",
      };
    }
  }
  return out;
}

export type ShownInsight = {
  content: Insight;
  chips: Chips;
  /** Which company each reference belongs to, for planning an action. */ companyOf: Record<string, string>;
  by: "ai" | "rules";
  model?: string;
  at?: string;
  current: boolean;
  /** Whether AI can be asked at all. */ on: boolean;
};
/** The summary to show: the one AI wrote, or the one fixed rules write until then. */
export async function shownInsight(
  v: Viewer,
  books: CompanyBooks[],
  alerts: AlertRow[],
  companyId: string | null,
): Promise<ShownInsight | null> {
  const about = companyId ? books.filter((b) => b.id === companyId) : books;
  if (!about.some((b) => b.entries.length)) return null;
  const names = namesFor(about),
    saved = await savedInsight(await getDb(), v, books, companyId),
    content = saved?.content ?? plainInsight(about, names),
    all = [
      content.headline,
      ...content.summary,
      ...content.unusual,
      ...content.risks,
      ...content.trend,
      ...content.actions,
    ],
    wanted = all.flatMap((c) => c.refs);
  return {
    content,
    chips: chipsFor(wanted, names, alerts),
    companyOf: Object.fromEntries(
      wanted.flatMap((r) => (names.byName.has(r) ? [[r, names.byName.get(r)!.companyId]] : [])),
    ),
    by: saved ? "ai" : "rules",
    model: saved?.model,
    at: saved?.at.toISOString(),
    current: saved?.current ?? true,
    on: aiOn(),
  };
}

export type ShownAnswer = Answer & { chips: Chips };
export function shownAnswer(a: Answer, books: CompanyBooks[], alerts: AlertRow[]): ShownAnswer {
  return {
    ...a,
    chips: chipsFor(
      a.refs.map((r) => r.reference),
      namesFor(books),
      alerts,
    ),
  };
}
