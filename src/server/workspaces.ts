import { and, asc, eq, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { isId, NotFound, Refused, type Viewer } from "./access";
import { lock, record, together } from "./store";

/** The most workspaces one person can have besides their own. */
export const MOST_WORKSPACES = 20;

/**
 * Who this is, and where they are. Everyone belongs to one workspace. A lead can also open the ones they made, and
 * nobody else's. `wanted` comes from a cookie, so it only counts when the database says that workspace is theirs.
 */
export async function viewerIn(db: Db, userId: string, wanted?: string): Promise<Viewer | null> {
  const [row] = await db
    .select({
      userId: s.user.id,
      name: s.user.name,
      email: s.user.email,
      role: s.user.role,
      off: s.user.disabledAt,
      mustChange: s.user.mustChange,
      institutionId: s.institutions.id,
      institution: s.institutions.name,
    })
    .from(s.user)
    .innerJoin(s.institutions, eq(s.institutions.id, s.user.institutionId))
    .where(eq(s.user.id, userId));
  if (!row || row.off) return null;
  const { off, ...person } = row,
    home: Viewer = { ...person, own: false };
  void off;
  if (home.role !== "lead" || !isId(wanted) || wanted === home.institutionId) return home;
  const [made] = await db
    .select({ id: s.institutions.id, name: s.institutions.name })
    .from(s.institutions)
    .where(and(eq(s.institutions.id, wanted), eq(s.institutions.ownerId, userId)));
  return made ? { ...home, institutionId: made.id, institution: made.name, own: true } : home;
}

/** The workspaces this person can open: where they belong first, then the ones they made. */
export const workspacesFor = (db: Db, v: Viewer) =>
  db
    .select({
      id: s.institutions.id,
      name: s.institutions.name,
      own: sql<boolean>`${s.institutions.ownerId} is not null`,
    })
    .from(s.institutions)
    .innerJoin(s.user, eq(s.user.id, v.userId))
    .where(
      or(
        eq(s.institutions.id, s.user.institutionId),
        v.role === "lead" ? eq(s.institutions.ownerId, s.user.id) : undefined,
      ),
    )
    .orderBy(sql`${s.institutions.ownerId} is not null`, asc(s.institutions.createdAt));
export type Workspace = Awaited<ReturnType<typeof workspacesFor>>[number];

export const nameOfPortfolio = z
  .string("Give it a name.")
  .trim()
  .min(2, "Give it a name.")
  .max(60, "Use 60 characters or fewer.");
const nameInput = z.object({ name: nameOfPortfolio });
/** An empty workspace of someone's own, to load other companies into. Nothing in it touches any other workspace. */
export async function makeWorkspace(db: Db, v: Viewer, raw: unknown) {
  if (v.role !== "lead") throw new Refused("Only a monitoring lead can do that.");
  const { name } = nameInput.parse(raw);
  return together(db, async (tx) => {
    const house = await lock(tx, v.institutionId),
      own = await workspacesFor(tx, v);
    if (own.some((w) => w.name.toLowerCase() === name.toLowerCase()))
      throw new z.ZodError([
        { code: "custom", path: ["name"], message: "You already have a portfolio with this name.", input: name },
      ]);
    if (own.length > MOST_WORKSPACES)
      throw new Refused(`You have ${MOST_WORKSPACES} portfolios already. Delete one you no longer need first.`);
    const [made] = await tx
      .insert(s.institutions)
      // Emails that its people forward come from the same addresses as at home.
      .values({ name, domain: house.domain, ownerId: v.userId })
      .returning({ id: s.institutions.id });
    await record(tx, { ...v, institutionId: made.id }, "workspace", `Made the portfolio “${name}”`);
    return made.id;
  });
}

/** Deletes a workspace that this person made, with everything in it. */
export async function deleteWorkspace(db: Db, v: Viewer, id: unknown) {
  if (!isId(id)) throw new NotFound("That portfolio");
  await together(db, async (tx) => {
    const [house] = await tx
      .select()
      .from(s.institutions)
      .where(and(eq(s.institutions.id, id), eq(s.institutions.ownerId, v.userId)))
      .for("update");
    if (!house) throw new NotFound("That portfolio");
    await forget(tx, v, house.id);
    await tx.delete(s.institutions).where(eq(s.institutions.id, house.id));
  });
}

/** Removes everything that was brought into a workspace. Companies take their transactions, alerts and notes along. */
async function forget(tx: Db, v: Viewer, institutionId: string) {
  // Questions belong to a person, so the ones about these companies are looked for by what they were about.
  const own = tx.select({ id: s.companies.id }).from(s.companies).where(eq(s.companies.institutionId, institutionId));
  await tx
    .delete(s.questions)
    .where(
      and(eq(s.questions.userId, v.userId), sql`${s.questions.scope}->>0 in (select id::text from ${own} as own)`),
    );
  await tx.delete(s.companies).where(eq(s.companies.institutionId, institutionId));
  await tx.delete(s.imports).where(eq(s.imports.institutionId, institutionId));
  await tx.delete(s.insights).where(eq(s.insights.institutionId, institutionId));
  await tx.delete(s.reports).where(eq(s.reports.institutionId, institutionId));
  await tx.delete(s.banks).where(eq(s.banks.institutionId, institutionId));
  await tx.delete(s.mailboxes).where(eq(s.mailboxes.institutionId, institutionId));
  await tx.update(s.institutions).set({ listed: [] }).where(eq(s.institutions.id, institutionId));
}
