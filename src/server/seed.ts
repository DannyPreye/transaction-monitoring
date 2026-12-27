import { randomUUID } from "node:crypto";
import { count, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { limitsSchema } from "@/lib/limits";
import { assertLead, Refused, type Viewer } from "./access";
import { importFile } from "./importing";
import { lock, record, together } from "./store";

/** The registry from the brief's README. Balances and limits are given in naira. */
const REGISTRY = [
  { name: "Alpha Commodities", bank: "bank-a", last4: "1234", opening: 8_000_000, floor: 2_000_000, large: 5_000_000 },
  { name: "Horizon Trading", bank: "bank-b", last4: "5678", opening: 15_000_000, floor: 5_000_000, large: 10_000_000 },
];
export const OPENED_ON = "2026-12-21";

export const DEMO = {
  /** Sees everything, with the 200 emails already imported. */ lead: "lead@bas-finance.example",
  /** Sees Alpha Commodities only. */ analyst: "alpha@bas-finance.example",
  /** An empty workspace, for trying the import from the start. */ practice: "practice@bas-finance.example",
};

/** The two companies from the registry, each with its account and limits. */
async function openBooks(db: Db, institutionId: string) {
  const companies: Record<string, string> = {};
  for (const r of REGISTRY) {
    const [c] = await db
      .insert(s.companies)
      .values({
        institutionId,
        name: r.name,
        limits: limitsSchema.parse({ floor: r.floor * 100, large: r.large * 100 }),
      })
      .returning({ id: s.companies.id });
    await db.insert(s.accounts).values({
      institutionId,
      companyId: c.id,
      bank: r.bank,
      last4: r.last4,
      opening: r.opening * 100,
      openedOn: OPENED_ON,
    });
    companies[r.name] = c.id;
  }
  return companies;
}
async function workspace(db: Db, name: string, practice: boolean) {
  const [house] = await db.insert(s.institutions).values({ name, domain: "bas-finance.example", practice }).returning();
  return { house, companies: await openBooks(db, house.id) };
}

async function person(
  db: Db,
  hash: string,
  house: typeof s.institutions.$inferSelect,
  p: { email: string; name: string; role: Viewer["role"]; companies?: string[] },
): Promise<Viewer> {
  const id = randomUUID();
  await db
    .insert(s.user)
    .values({ id, email: p.email, name: p.name, role: p.role, institutionId: house.id, emailVerified: true });
  await db
    .insert(s.account)
    .values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: hash });
  if (p.companies?.length)
    await db.insert(s.userCompanies).values(p.companies.map((companyId) => ({ userId: id, companyId })));
  return {
    userId: id,
    name: p.name,
    email: p.email,
    role: p.role,
    institutionId: house.id,
    institution: house.name,
    practice: house.practice,
  };
}

/** Creates the demo workspaces and logins once. The emails go through the same import that everyone uses. */
export async function seed(db: Db, passwordHash: string, file?: { name: string; bytes: Uint8Array }) {
  const [{ n }] = await db.select({ n: count() }).from(s.institutions);
  if (n) return null;
  const people = await together(db, async (tx) => {
    const main = await workspace(tx, "BAS Finance", false),
      practice = await workspace(tx, "Practice workspace", true);
    return {
      lead: await person(tx, passwordHash, main.house, { email: DEMO.lead, name: "Monitoring lead", role: "lead" }),
      analyst: await person(tx, passwordHash, main.house, {
        email: DEMO.analyst,
        name: "Alpha analyst",
        role: "analyst",
        companies: [main.companies["Alpha Commodities"]],
      }),
      practice: await person(tx, passwordHash, practice.house, {
        email: DEMO.practice,
        name: "Practice lead",
        role: "lead",
      }),
    };
  });
  if (file) await importFile(db, people.lead, file.name, file.bytes);
  return people;
}

/** Puts a practice workspace back to how it began: the two companies, their opening balances, and no emails. */
export async function restartPractice(db: Db, v: Viewer) {
  assertLead(v);
  if (!v.practice) throw new Refused("Only the practice workspace can be started again.");
  await together(db, async (tx) => {
    await lock(tx, v.institutionId);
    // Companies take their accounts, transactions, alerts, notes and AI summaries with them.
    await tx.delete(s.companies).where(eq(s.companies.institutionId, v.institutionId));
    await tx.delete(s.imports).where(eq(s.imports.institutionId, v.institutionId));
    await tx.delete(s.insights).where(eq(s.insights.institutionId, v.institutionId));
    await tx
      .delete(s.questions)
      .where(
        inArray(
          s.questions.userId,
          tx.select({ id: s.user.id }).from(s.user).where(eq(s.user.institutionId, v.institutionId)),
        ),
      );
    await openBooks(tx, v.institutionId);
    await record(tx, v, "practice", "Started the practice workspace again");
  });
}
