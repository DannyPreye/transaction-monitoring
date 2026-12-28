import "server-only";
import { and, count, desc, eq, isNull, ne } from "drizzle-orm";
import { cache } from "react";
import { getDb } from "@/db";
import * as s from "@/db/schema";
import { bankName } from "@/lib/banks";
import { blocks, edges, type Block } from "@/lib/chart";
import type { Day, Entry } from "@/lib/ledger";
import { isLarge, who } from "@/lib/rules";
import type { Chip } from "@/components/ref-chip";
import type { Flag, Point } from "@/components/waterline";
import { NotFound, visible, type Viewer } from "./access";
import { banksFor } from "./banks";
import { booksFor, type CompanyBooks } from "./books";
import { mailboxesFor } from "./mailbox";
import { workspacesFor } from "./workspaces";

/** The companies this person may see, worked out once for each request. */
export const myBooks = cache(async (v: Viewer) => booksFor(await getDb(), v));
/** The banks whose emails are read here. */
export const myBanks = cache(async (v: Viewer) => banksFor(await getDb(), v.institutionId));
/** The mailboxes that are read by themselves. Only leads see them. */
export const myMailboxes = cache(async (v: Viewer) => (v.role === "lead" ? mailboxesFor(await getDb(), v) : []));
/** Whether one of them has not been looked at for ten minutes. */
export const mailboxesDue = (list: Awaited<ReturnType<typeof myMailboxes>>) =>
  list.some((m) => !m.pausedAt && !m.stopped && (!m.checkedAt || Date.now() - m.checkedAt.getTime() > 10 * 60_000));
/** The workspaces this person can open. */
export const myWorkspaces = cache(async (v: Viewer) => workspacesFor(await getDb(), v));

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
  const large = b.entries.filter((e) => isLarge(e, b.limits));
  return {
    name: b.name,
    points: b.entries.map(point),
    opening: b.opening,
    ...edges(b.days),
    floor: b.limits.floor,
    blocks: blocks(b.days),
    flags: [
      ...large.map((e): Flag => ({ at: e.at.getTime(), total: e.total, what: "large", text: e.reference })),
      ...b.refused.map((f): Flag => ({
        at: f.at.getTime(),
        total: b.entries.findLast((e) => e.at <= f.at)?.total ?? b.opening,
        what: "refused",
        text: f.reference,
      })),
    ],
  };
}
/** Transactions with the company and account they belong to, as the lists show them. */
export function rowsOf(b: CompanyBooks, entries = b.entries) {
  const accounts = new Map(b.accounts.map((a) => [a.id, `${bankName(a.bank)} ••${a.last4}`]));
  return entries.map((e) => ({
    ...e,
    companyId: b.id,
    company: b.name,
    account: accounts.get(e.accountId)!,
    floor: b.limits.floor,
  }));
}
/** Every transaction of these companies in one list, the newest first. */
export const register = (books: CompanyBooks[]) =>
  books
    .flatMap((b) => rowsOf(b))
    .sort((x, y) => x.at.getTime() - y.at.getTime())
    .reverse();
export const chip = (e: Entry): Chip => ({
  id: e.id,
  reference: e.reference,
  kind: e.kind,
  amount: e.amount,
  who: who(e),
  at: e.at.getTime(),
  total: e.total,
});
/** Several companies' cash added together, one step for each transaction in any of them. */
export function totalChart(books: CompanyBooks[]) {
  const now = new Map(books.map((b) => [b.id, b.opening])),
    opening = [...now.values()].reduce((a, x) => a + x, 0),
    days = allDays(books);
  let total = opening;
  const points = books
    .flatMap((b) => b.entries.map((e) => ({ e, b })))
    .sort((x, y) => x.e.at.getTime() - y.e.at.getTime())
    .map(({ e, b }): Point => {
      total += e.total - now.get(b.id)!;
      now.set(b.id, e.total);
      return { ...point(e), total, company: b.name };
    });
  return { name: "all companies together", points, opening, ...edges(days), blocks: blocks(days) };
}
/** Every company's days added together. */
export function allDays(books: CompanyBooks[]): Day[] {
  const days = new Map<string, Day>();
  for (const b of books)
    for (const d of b.days) {
      const had = days.get(d.day);
      days.set(
        d.day,
        had
          ? {
              ...had,
              moneyIn: had.moneyIn + d.moneyIn,
              moneyOut: had.moneyOut + d.moneyOut,
              net: had.net + d.net,
              count: had.count + d.count,
              countIn: had.countIn + d.countIn,
              countOut: had.countOut + d.countOut,
              close: had.close + d.close,
              low: had.low + d.low,
            }
          : d,
      );
    }
  return [...days.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
}
