import { and, eq, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { Db } from "@/db";
import * as s from "@/db/schema";

/** Someone who is signed in, and what they may do. */
export type Viewer = {
  userId: string;
  name: string;
  email: string;
  role: "lead" | "analyst";
  /** The workspace that is open. */ institutionId: string;
  institution: string;
  /** They made it themselves. */ own: boolean;
  /** They were given a password, and must choose their own before anything else. */ mustChange: boolean;
};

/** An expected problem. The message is written for the person using the app. */
export class Refused extends Error {}
/** Says the same thing whether a record does not exist or belongs to somebody else. */
export class NotFound extends Refused {
  constructor(what = "That record") {
    super(`${what} does not exist, or you do not have access to it.`);
  }
}

/**
 * The one rule about who sees what. Every query about companies, transactions, alerts, notes, emails or AI answers
 * passes its company through here. Leads see every company in their institution, analysts only the ones given to them.
 * It is checked by the database on every request, so taking someone's access away works at once.
 */
export function visible(v: Viewer, companyId: AnyPgColumn): SQL {
  return v.role === "lead"
    ? sql`${companyId} in (select c.id from ${s.companies} c where c.institution_id = ${v.institutionId})`
    : sql`${companyId} in (select c.id from ${s.companies} c join ${s.userCompanies} uc on uc.company_id = c.id where c.institution_id = ${v.institutionId} and uc.user_id = ${v.userId})`;
}

/** For importing, held emails and settings. */
export function assertLead(v: Viewer) {
  if (v.role !== "lead") throw new Refused("Only a monitoring lead can do that.");
}

export const isId = (id: unknown): id is string =>
  typeof id === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);

/** One company, if this person may see it. */
export async function companyFor(db: Db, v: Viewer, id: unknown) {
  if (!isId(id)) throw new NotFound("That company");
  const [c] = await db
    .select()
    .from(s.companies)
    .where(and(eq(s.companies.id, id), visible(v, s.companies.id)));
  if (!c) throw new NotFound("That company");
  return c;
}
