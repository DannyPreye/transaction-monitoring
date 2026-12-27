import "server-only";
import { and, count, desc, eq, isNull, ne } from "drizzle-orm";
import { cache } from "react";
import { getDb } from "@/db";
import * as s from "@/db/schema";
import { blocks, edges, type Block } from "@/lib/chart";
import type { Entry } from "@/lib/ledger";
import { who } from "@/lib/rules";
import type { Flag, Point } from "@/components/waterline";
import { NotFound, visible, type Viewer } from "./access";
import { booksFor, type CompanyBooks } from "./books";

/** The companies this person may see, worked out once for each request. */
export const myBooks = cache(async (v: Viewer) => booksFor(await getDb(), v));

/** How many things are waiting, for the menu. */
export const waiting = cache(async (v: Viewer) => {
  const db = await getDb();
  const [[alerts], [held]] = await Promise.all([
    db
      .select({ n: count() })
      .from(s.alerts)
      .where(and(visible(v, s.alerts.companyId), isNull(s.alerts.withdrawnAt), ne(s.alerts.status, "resolved"))),
    v.role === "lead"
      ? db
          .select({ n: count() })
          .from(s.emails)
          .where(and(eq(s.emails.institutionId, v.institutionId), eq(s.emails.result, "held")))
      : [{ n: 0 }],
  ]);
  return { alerts: alerts.n, held: held.n };
});

export type AlertRow = typeof s.alerts.$inferSelect;
/** Alerts that still apply, newest first. */
export const myAlerts = cache(async (v: Viewer): Promise<AlertRow[]> =>
  (await getDb())
    .select()
    .from(s.alerts)
    .where(and(visible(v, s.alerts.companyId), isNull(s.alerts.withdrawnAt)))
    .orderBy(desc(s.alerts.startedAt)),
);

/** One company, or "not found" when it belongs to somebody else. */
export async function oneBook(v: Viewer, id: string): Promise<CompanyBooks> {
  const b = (await myBooks(v)).find((x) => x.id === id);
  if (!b) throw new NotFound("That company");
  return b;
}

export const point = (e: Entry): Point => ({
  id: e.id,
  at: e.at.getTime(),
  reference: e.reference,
  kind: e.kind,
  amount: e.amount,
  who: who(e),
  total: e.total,
});
/** Everything the waterline chart needs for one company. */
export function chartOf(b: CompanyBooks): {
  name: string;
  points: Point[];
  opening: number;
  from: number;
  to: number;
  floor: number;
  blocks: Block[];
  flags: Flag[];
} {
  const large = b.entries.filter((e) => e.kind === "debit" && e.amount > b.limits.large);
  return {
    name: b.name,
    points: b.entries.map(point),
    opening: b.opening,
    ...edges(b.days),
    floor: b.limits.floor,
    blocks: blocks(b.days),
    flags: [
      ...large.map((e): Flag => ({
        at: e.at.getTime(),
        total: e.total,
        what: "large",
        text: e.reference,
        href: `/transactions/${e.id}`,
      })),
      ...b.refused.map((f): Flag => ({
        at: f.at.getTime(),
        total: b.entries.findLast((e) => e.at <= f.at)?.total ?? b.opening,
        what: "refused",
        text: f.reference,
        href: f.id,
      })),
    ],
  };
}
export const cashOf = (b: Pick<CompanyBooks, "entries" | "opening">) => b.entries.at(-1)?.total ?? b.opening;
/** The moment the figures run up to: the newest transaction, not the clock on the wall. */
export const latest = (books: CompanyBooks[]) =>
  books.reduce<Date | null>((a, b) => {
    const at = b.entries.at(-1)?.at;
    return at && (!a || at > a) ? at : a;
  }, null);
