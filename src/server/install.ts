import { and, count, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { openAll, type Chosen } from "@/lib/upload";
import { domainInput } from "./banks";
import { importMail } from "./importing";
import { savePerson } from "./people";
import { keepList, missingFrom, setUp } from "./setup";
import { together } from "./store";
import { viewerIn } from "./workspaces";

/** The organisation that uses this installation. It is read from a file, so none of it is part of the app. */
export const installInput = z
  .object({
    name: z.string().trim().min(2).max(60),
    /** Its own email domain. */ domain: domainInput,
    people: z.array(
      z.object({
        name: z.string().trim().min(2).max(120),
        email: z.email().toLowerCase(),
        role: z.enum(["lead", "analyst"]).default("lead"),
        /** By name. Only for an analyst. */ companies: z.array(z.string()).default([]),
      }),
    ),
  })
  .refine((x) => x.people.some((p) => p.role === "lead"), "At least one person must be a lead.");

const naira = (kobo: number | null) => (kobo ? String(kobo / 100) : "");
/**
 * Sets up an empty database: the organisation, the people who sign in, and the files to start with, if there are any.
 * The files go through the same steps as when a person loads them. Only accounts on a list that came with them are
 * added, because a person wrote that list. Does nothing when there is an organisation already.
 */
export async function install(db: Db, raw: unknown, passwordHash: string, files: Chosen[] = []) {
  const x = installInput.parse(raw),
    [{ n }] = await db.select({ n: count() }).from(s.institutions);
  if (n) return null;
  const { mail, listed } = await openAll(files),
    { house, ids } = await together(db, async (tx) => {
      const [made] = await tx
          .insert(s.institutions)
          .values({ name: x.name, domain: x.domain })
          .returning({ id: s.institutions.id }),
        people: string[] = [];
      for (const p of x.people) people.push(await savePerson(tx, made.id, { ...p, companies: [] }, passwordHash));
      return { house: made.id, ids: people };
    }),
    lead = (await viewerIn(db, ids[x.people.findIndex((p) => p.role === "lead")]))!;
  await keepList(db, lead, listed);
  // The same messages may be there twice, in two formats. The second adds nothing.
  for (const m of mail) await importMail(db, lead, m);
  const { senders, accounts } = await missingFrom(db, lead),
    ready = accounts.filter((a) => a.listed && !a.twin && a.listed.opening !== null && a.listed.openedOn);
  if (ready.length)
    await setUp(db, lead, {
      senders: Object.fromEntries(
        senders.filter((f) => !f.refused).map((f, i) => [i, { domain: f.domain, name: f.name || f.domain }]),
      ),
      accounts: Object.fromEntries(
        ready.map(({ bank, domain, last4, listed: l }, i) => [
          i,
          {
            bank: bank ?? undefined,
            domain: domain ?? undefined,
            last4,
            company: l!.company,
            opening: String(l!.opening! / 100),
            openedOn: l!.openedOn!,
            floor: naira(l!.floor),
            large: naira(l!.large),
          },
        ]),
      ),
    });
  for (const [i, p] of x.people.entries()) {
    if (p.role !== "analyst" || !p.companies.length) continue;
    const theirs = await db
      .select({ id: s.companies.id })
      .from(s.companies)
      .where(and(eq(s.companies.institutionId, house), inArray(s.companies.name, p.companies)));
    if (theirs.length)
      await db.insert(s.userCompanies).values(theirs.map((c) => ({ userId: ids[i], companyId: c.id })));
  }
  const many = async (table: typeof s.companies | typeof s.transactions) =>
    (await db.select({ n: count() }).from(table).where(eq(table.institutionId, house)))[0].n;
  return {
    name: x.name,
    people: x.people.map((p) => p.email),
    companies: await many(s.companies),
    transactions: await many(s.transactions),
  };
}
