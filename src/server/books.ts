import { and, asc, eq, inArray, type SQL } from "drizzle-orm";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { runBalances, type Entry, type Posted } from "@/lib/ledger";
import { withDefaults, type Limits } from "@/lib/limits";
import type { Kobo } from "@/lib/money";
import { booksOf, type Books } from "@/lib/rules";
import { dayOf } from "@/lib/time";
import { visible, type Viewer } from "./access";

export type Account = { id: string; bank: string; last4: string; opening: Kobo; openedOn: string };
export type CompanyBooks = Books & { id: string; name: string; accounts: Account[]; limits: Limits };

/**
 * Loads companies with every transaction and works out their balances. All figures in the app, on every page,
 * in every alert and in everything given to AI, come from here, so they cannot disagree.
 */
async function load(db: Db, where: SQL | undefined): Promise<CompanyBooks[]> {
  const companies = await db.select().from(s.companies).where(where).orderBy(asc(s.companies.name));
  if (!companies.length) return [];
  const ids = companies.map((c) => c.id);
  // One after another, because this also runs inside a transaction, and that has a single connection.
  const accounts = await db
      .select()
      .from(s.accounts)
      .where(inArray(s.accounts.companyId, ids))
      // Several that were found in the emails can be added in one step, and then have one time.
      .orderBy(asc(s.accounts.createdAt), asc(s.accounts.bank), asc(s.accounts.last4)),
    rows = await db
      .select({
        id: s.transactions.id,
        companyId: s.transactions.companyId,
        accountId: s.transactions.accountId,
        reference: s.transactions.reference,
        refOrder: s.transactions.refOrder,
        kind: s.transactions.kind,
        amount: s.transactions.amount,
        at: s.transactions.occurredAt,
        about: s.transactions.about,
        party: s.transactions.party,
        reported: s.transactions.reported,
      })
      .from(s.transactions)
      .where(inArray(s.transactions.companyId, ids)),
    refused = await db
      .select({
        id: s.failedPayments.id,
        companyId: s.failedPayments.companyId,
        accountId: s.failedPayments.accountId,
        reference: s.failedPayments.reference,
        amount: s.failedPayments.amount,
        at: s.failedPayments.occurredAt,
        about: s.failedPayments.about,
        party: s.failedPayments.party,
        why: s.failedPayments.why,
      })
      .from(s.failedPayments)
      .where(inArray(s.failedPayments.companyId, ids))
      .orderBy(asc(s.failedPayments.occurredAt));
  return companies.map((c) => {
    const own = accounts.filter((a) => a.companyId === c.id),
      entries: Entry[] = runBalances(
        Object.fromEntries(own.map((a) => [a.id, a.opening])),
        rows.filter((r) => r.companyId === c.id).map(({ companyId, ...r }): Posted => (void companyId, r)),
      );
    return {
      id: c.id,
      name: c.name,
      accounts: own.map(({ id, bank, last4, opening, openedOn }) => ({ id, bank, last4, opening, openedOn })),
      ...booksOf({
        opening: own.reduce((a, x) => a + x.opening, 0),
        openedOn: own.map((a) => a.openedOn).sort()[0] ?? dayOf(new Date()),
        entries,
        refused: refused.filter((r) => r.companyId === c.id),
        limits: withDefaults(c.limits),
      }),
    };
  });
}

/** The companies this person may see. */
export const booksFor = (db: Db, v: Viewer, companyId?: string) =>
  load(db, and(visible(v, s.companies.id), companyId ? eq(s.companies.id, companyId) : undefined));
/** For work the app does itself after an import, when nobody's view is involved. */
export const booksById = (db: Db, companyIds: string[]) => load(db, inArray(s.companies.id, companyIds));
