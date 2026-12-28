import { randomBytes, randomUUID } from "node:crypto";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { and, eq, inArray, like, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { assertLead, NotFound, Refused, type Viewer } from "./access";
import { assertNotShared, isShared } from "./shared";
import { attemptsOf } from "./signin";
import { lock, record, together } from "./store";

export type NewPerson = {
  name: string;
  email: string;
  role: Viewer["role"];
  /** The companies an analyst may see. A lead sees every one. */ companies?: string[];
  /** They must choose their own password at their first sign-in. */ mustChange?: boolean;
};
/** Saves someone who may sign in, with the hash of their password. */
export async function savePerson(tx: Db, institutionId: string, p: NewPerson, passwordHash: string) {
  const id = randomUUID();
  await tx.insert(s.user).values({
    id,
    name: p.name,
    email: p.email,
    role: p.role,
    institutionId,
    emailVerified: true,
    mustChange: p.mustChange ?? false,
  });
  await tx
    .insert(s.account)
    .values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: passwordHash });
  await assign(tx, id, p);
  return id;
}
async function assign(tx: Db, userId: string, p: Pick<NewPerson, "role" | "companies">) {
  await tx.delete(s.userCompanies).where(eq(s.userCompanies.userId, userId));
  if (p.role === "analyst" && p.companies?.length)
    await tx.insert(s.userCompanies).values(p.companies.map((companyId) => ({ userId, companyId })));
}

/* ---- What a monitoring lead can do ---- */
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";
/** A password to hand to somebody once. It is easy to read out, and too long to guess. */
export function oneTimePassword() {
  let out = "";
  // Numbers that would make some letters likelier than others are left out.
  while (out.length < 16)
    for (const b of randomBytes(24)) if (b < 248 && out.length < 16) out += LETTERS[b % LETTERS.length];
  return out.replace(/.{4}(?=.)/g, "$&-");
}
/** What is shown once to whoever made it, and kept nowhere. */
export type Handover = { name: string; email: string; password: string };

const wrong = (field: string, message: string) =>
  new z.ZodError([{ code: "custom", path: [field], message, input: undefined }]);
export const personInput = z.object({
  name: z.string("Enter their name.").trim().min(2, "Enter their name.").max(120, "Use 120 characters or fewer."),
  email: z
    .string("Enter their email address.")
    .trim()
    .toLowerCase()
    .max(200, "Use 200 characters or fewer.")
    .pipe(z.email("Enter an email address, such as ada@company.com.")),
  role: z.enum(["lead", "analyst"], "Choose what they may do."),
  companies: z.array(z.uuid()).default([]),
});

/** People are managed where they belong, by somebody who is a lead there at this moment. */
async function leadHere(tx: Db, v: Viewer) {
  assertLead(v);
  if (v.own) throw new Refused("Only you can open this portfolio. Open your organisation's to manage people.");
  await lock(tx, v.institutionId);
  const [me] = await tx
    .select({ role: s.user.role, off: s.user.disabledAt })
    .from(s.user)
    .where(eq(s.user.id, v.userId));
  assertLead(me && !me.off ? { ...v, role: me.role } : { ...v, role: "analyst" });
}
async function personHere(tx: Db, v: Viewer, id: unknown) {
  const [p] = await tx
    .select()
    .from(s.user)
    .where(and(eq(s.user.id, String(id)), eq(s.user.institutionId, v.institutionId)));
  if (!p) throw new NotFound("That person");
  return p;
}
async function emailFree(tx: Db, email: string, except = "") {
  const [had] = await tx
    .select({ name: s.user.name, off: s.user.disabledAt })
    .from(s.user)
    .where(and(eq(sql`lower(${s.user.email})`, email), ne(s.user.id, except)));
  if (had) throw wrong("email", `Someone already signs in with this address${had.off ? ". Their access is off" : ""}.`);
}
/** The companies that were ticked, as long as they are in this portfolio. */
async function chosen(tx: Db, v: Viewer, p: z.output<typeof personInput>) {
  if (p.role === "lead") return [];
  const all = await tx
      .select({ id: s.companies.id, name: s.companies.name })
      .from(s.companies)
      .where(eq(s.companies.institutionId, v.institutionId)),
    theirs = all.filter((c) => p.companies.includes(c.id));
  if (theirs.length !== new Set(p.companies).size) throw new NotFound("One of these companies");
  if (all.length && !theirs.length) throw wrong("companies", "Tick at least one company.");
  return theirs;
}
const may = (role: Viewer["role"], theirs: { name: string }[]) =>
  role === "lead" ? "every company" : theirs.map((c) => c.name).join(", ") || "no companies yet";

/** Adds someone with a password that is shown once. They choose their own when they sign in. */
export async function addPerson(db: Db, v: Viewer, raw: unknown): Promise<Handover> {
  assertLead(v);
  const p = personInput.parse(raw),
    password = oneTimePassword(),
    hash = await hashPassword(password);
  await together(db, async (tx) => {
    await leadHere(tx, v);
    await emailFree(tx, p.email);
    const theirs = await chosen(tx, v, p);
    await savePerson(tx, v.institutionId, { ...p, companies: theirs.map((c) => c.id), mustChange: true }, hash);
    await record(tx, v, "people", `Added ${p.name} (${p.email}), who may see ${may(p.role, theirs)}`);
  });
  return { name: p.name, email: p.email, password };
}

export async function changePerson(db: Db, v: Viewer, id: unknown, raw: unknown) {
  assertLead(v);
  const p = personInput.parse(raw);
  return together(db, async (tx) => {
    await leadHere(tx, v);
    const had = await personHere(tx, v, id);
    assertNotShared(had.email);
    if (had.id === v.userId && p.role !== "lead")
      throw wrong("role", "You cannot take this away from yourself. Another lead can.");
    await emailFree(tx, p.email, had.id);
    const theirs = await chosen(tx, v, p);
    await tx
      .update(s.user)
      .set({ name: p.name, email: p.email, role: p.role, updatedAt: new Date() })
      .where(eq(s.user.id, had.id));
    await assign(tx, had.id, { role: p.role, companies: theirs.map((c) => c.id) });
    await record(tx, v, "people", `Changed ${p.name} (${p.email}), who may see ${may(p.role, theirs)}`);
    return p.name;
  });
}

/** Turns someone's access off, which signs them out at once, or on again. What they recorded stays. */
export async function setAccess(db: Db, v: Viewer, id: unknown, on: boolean) {
  assertLead(v);
  return together(db, async (tx) => {
    await leadHere(tx, v);
    const p = await personHere(tx, v, id);
    assertNotShared(p.email);
    if (p.id === v.userId) throw new Refused("You cannot turn off your own access. Another lead can.");
    if (!p.disabledAt === on) return p.name;
    await tx
      .update(s.user)
      .set({ disabledAt: on ? null : new Date(), updatedAt: new Date() })
      .where(eq(s.user.id, p.id));
    if (!on) await tx.delete(s.session).where(eq(s.session.userId, p.id));
    await record(tx, v, "people", `Turned ${on ? "on" : "off"} the access of ${p.name} (${p.email})`);
    return p.name;
  });
}

/** A new password for someone who forgot theirs. It signs them out everywhere, and is shown once. */
export async function givePassword(db: Db, v: Viewer, id: unknown): Promise<Handover> {
  assertLead(v);
  const password = oneTimePassword(),
    hash = await hashPassword(password);
  return together(db, async (tx) => {
    await leadHere(tx, v);
    const p = await personHere(tx, v, id);
    assertNotShared(p.email);
    if (p.id === v.userId) throw new Refused("Change your own password under your name in the menu.");
    if (p.disabledAt) throw new Refused("Their access is off. Turn it on first.");
    await setPassword(tx, p.id, hash, true);
    await tx.delete(s.session).where(eq(s.session.userId, p.id));
    // Whoever forgot a password has often tried too many times already.
    await tx.delete(s.attempts).where(or(...attemptsOf(p.email).map((key) => like(s.attempts.key, key))));
    await record(tx, v, "people", `Gave ${p.name} (${p.email}) a new password to change`);
    return { name: p.name, email: p.email, password };
  });
}

/* ---- What everyone can do ---- */
async function setPassword(tx: Db, userId: string, hash: string, mustChange: boolean) {
  await tx
    .update(s.account)
    .set({ password: hash, updatedAt: new Date() })
    .where(and(eq(s.account.userId, userId), eq(s.account.providerId, "credential")));
  await tx.update(s.user).set({ mustChange, updatedAt: new Date() }).where(eq(s.user.id, userId));
}

/** The same limits that the sign-in library has. */
export const PASSWORD = { min: 12, max: 128 };
export const passwordInput = z
  .object({
    current: z.string().optional(),
    password: z
      .string("Choose a password.")
      .min(PASSWORD.min, `Use ${PASSWORD.min} characters or more.`)
      .max(PASSWORD.max, `Use ${PASSWORD.max} characters or fewer.`)
      .refine((x) => new Set(x).size >= 5, "Use more letters and numbers that are different."),
    again: z.string("Type it again."),
  })
  .refine((x) => x.password === x.again, { path: ["again"], message: "This is not the same as the one above." });

/**
 * Changes someone's own password and signs them out everywhere else. The one they have now is asked for, except when
 * they signed in with one that somebody else gave them.
 */
export async function changePassword(
  db: Db,
  who: Pick<Viewer, "userId" | "mustChange" | "institutionId" | "email"> & { sessionId: string },
  raw: unknown,
) {
  assertNotShared(who.email);
  const x = passwordInput.parse(raw),
    [had] = await db
      .select({ hash: s.account.password, mustChange: s.user.mustChange })
      .from(s.account)
      .innerJoin(s.user, eq(s.user.id, s.account.userId))
      .where(and(eq(s.account.userId, who.userId), eq(s.account.providerId, "credential")));
  if (!had?.hash) throw new NotFound("Your password");
  if (!had.mustChange && !(await verifyPassword({ hash: had.hash, password: x.current ?? "" })))
    throw wrong("current", "This is not your password now.");
  if (x.password.toLowerCase().includes(who.email)) throw wrong("password", "Leave your email address out of it.");
  if (await verifyPassword({ hash: had.hash, password: x.password }))
    throw wrong("password", "Choose one that is different from the one you have.");
  const hash = await hashPassword(x.password);
  await together(db, async (tx) => {
    await setPassword(tx, who.userId, hash, false);
    await tx.delete(s.session).where(and(eq(s.session.userId, who.userId), ne(s.session.id, who.sessionId)));
    await tx.insert(s.activity).values({
      institutionId: who.institutionId,
      actorId: who.userId,
      action: "people",
      summary: "Changed their own password",
    });
  });
}

/** Signs someone out everywhere except here. */
export const leaveOthers = async (db: Db, userId: string, sessionId: string) =>
  (
    await db
      .delete(s.session)
      .where(and(eq(s.session.userId, userId), ne(s.session.id, sessionId)))
      .returning({ id: s.session.id })
  ).length;

/** Everyone who can or could sign in to this portfolio, with what they may see. */
export async function peopleHere(db: Db, v: Viewer) {
  assertLead(v);
  if (v.own) return [];
  const people = await db
      .select({
        id: s.user.id,
        name: s.user.name,
        email: s.user.email,
        role: s.user.role,
        off: s.user.disabledAt,
        waiting: s.user.mustChange,
      })
      .from(s.user)
      .where(eq(s.user.institutionId, v.institutionId))
      .orderBy(sql`${s.user.disabledAt} is not null`, s.user.createdAt),
    given = people.length
      ? await db
          .select({ userId: s.userCompanies.userId, id: s.companies.id, name: s.companies.name })
          .from(s.userCompanies)
          .innerJoin(s.companies, eq(s.companies.id, s.userCompanies.companyId))
          .where(
            inArray(
              s.userCompanies.userId,
              people.map((p) => p.id),
            ),
          )
      : [];
  return people.map((p) => ({
    ...p,
    companies: given.filter((g) => g.userId === p.id),
    shared: isShared(p.email),
  }));
}
export type Person = Awaited<ReturnType<typeof peopleHere>>[number];
