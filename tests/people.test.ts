import { randomUUID } from "node:crypto";
import { verifyPassword } from "better-auth/crypto";
import { count, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import type { Viewer } from "@/server/access";
import { addAccount, removeCompany } from "@/server/accounts";
import { booksFor } from "@/server/books";
import {
  addPerson,
  changePassword,
  changePerson,
  givePassword,
  leaveOthers,
  oneTimePassword,
  peopleHere,
  setAccess,
} from "@/server/people";
import { startAttempt } from "@/server/signin";
import { makeWorkspace, viewerIn } from "@/server/workspaces";
import { world } from "./world";

let db: Db, lead: Viewer, analyst: Viewer, other: Viewer, alpha: string, horizon: string;
beforeEach(async () => {
  ({ db, lead, analyst, other } = await world());
  const books = await booksFor(db, lead);
  [alpha, horizon] = ["Alpha", "Horizon"].map((n) => books.find((b) => b.name.startsWith(n))!.id);
});

const ADA = { name: "Ada Obi", email: " Ada@BAS-finance.example ", role: "analyst" };
const idOf = async (email: string) =>
  (await db.select({ id: s.user.id }).from(s.user).where(eq(s.user.email, email)))[0].id;
const works = async (id: string, password: string) => {
  const [a] = await db.select({ hash: s.account.password }).from(s.account).where(eq(s.account.userId, id));
  return verifyPassword({ hash: a.hash!, password });
};
const session = async (userId: string) => {
  const id = randomUUID();
  await db.insert(s.session).values({ id, userId, token: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) });
  return id;
};
const sessions = async (userId: string) =>
  (await db.select({ n: count() }).from(s.session).where(eq(s.session.userId, userId)))[0].n;
/** Which fields a refusal is about, or its message when it is about no field. */
const problem = (work: Promise<unknown>) =>
  work.then(
    () => "nothing wrong",
    (e) => e.issues?.map((i: { path: string[] }) => i.path[0]).join() ?? e.message,
  );
const LEADS = "Only a monitoring lead can do that.";

describe("adding people", () => {
  it("adds an analyst who sees only the companies that were ticked, with a password shown once", async () => {
    const given = await addPerson(db, lead, { ...ADA, companies: [horizon] });
    expect(given).toMatchObject({ name: "Ada Obi", email: "ada@bas-finance.example" });
    expect(given.password).toMatch(/^(?:[a-z2-9]{4}-){3}[a-z2-9]{4}$/);
    const id = await idOf(given.email),
      ada = (await viewerIn(db, id))!;
    expect(await works(id, given.password)).toBe(true);
    expect([ada.role, ada.mustChange]).toEqual(["analyst", true]);
    expect((await booksFor(db, ada)).map((b) => b.name)).toEqual(["Horizon Trading"]);
    // Neither the database nor the list of what people did has the password in it.
    expect(JSON.stringify(await db.select().from(s.activity))).not.toContain(given.password);
    expect(JSON.stringify(await db.select().from(s.account))).not.toContain(given.password);
  });

  it("adds a lead who sees everything", async () => {
    const { email } = await addPerson(db, lead, { ...ADA, role: "lead" });
    expect(await booksFor(db, (await viewerIn(db, await idOf(email)))!)).toHaveLength(2);
  });

  it("makes passwords that are never the same", () => {
    expect(new Set(Array.from({ length: 200 }, oneTimePassword)).size).toBe(200);
  });

  it("says beside the field what is wrong", async () => {
    expect(await problem(addPerson(db, lead, { ...ADA, name: "", companies: [alpha] }))).toBe("name");
    expect(await problem(addPerson(db, lead, { ...ADA, email: "ada", companies: [alpha] }))).toBe("email");
    expect(await problem(addPerson(db, lead, { ...ADA, email: "ALPHA@bas-finance.example", companies: [alpha] }))).toBe(
      "email",
    );
    expect(await problem(addPerson(db, lead, { ...ADA, role: "owner", companies: [alpha] }))).toBe("role");
    expect(await problem(addPerson(db, lead, ADA))).toBe("companies");
  });

  it("is only for leads, only where they belong, and only with companies that are there", async () => {
    expect(await problem(addPerson(db, analyst, { ...ADA, companies: [alpha] }))).toBe(LEADS);
    expect(await problem(addPerson(db, other, { ...ADA, companies: [alpha] }))).toContain("do not have access");
    const mine = (await viewerIn(db, lead.userId, await makeWorkspace(db, lead, { name: "Mine" })))!;
    expect(mine.own).toBe(true);
    expect(await problem(addPerson(db, mine, { ...ADA, role: "lead" }))).toContain("Only you can open this portfolio");
    expect(await peopleHere(db, mine)).toEqual([]);
  });
});

describe("changing people", () => {
  it("changes what someone may see at once", async () => {
    const person = { name: analyst.name, email: analyst.email, role: "analyst" };
    await changePerson(db, lead, analyst.userId, { ...person, companies: [horizon] });
    expect((await booksFor(db, analyst)).map((b) => b.name)).toEqual(["Horizon Trading"]);
    await changePerson(db, lead, analyst.userId, { ...person, role: "lead" });
    expect((await viewerIn(db, analyst.userId))!.role).toBe("lead");
    expect((await peopleHere(db, lead)).find((p) => p.id === analyst.userId)!.companies).toEqual([]);
  });

  it("keeps a lead from locking themselves out", async () => {
    const me = { name: lead.name, email: lead.email };
    expect(await problem(changePerson(db, lead, lead.userId, { ...me, role: "analyst", companies: [alpha] }))).toBe(
      "role",
    );
    expect(await problem(setAccess(db, lead, lead.userId, false))).toContain("your own access");
    expect(await problem(givePassword(db, lead, lead.userId))).toContain("your own password");
    // A name can still be corrected.
    expect(await changePerson(db, lead, lead.userId, { ...me, name: "Chidi Eze", role: "lead" })).toBe("Chidi Eze");
  });

  it("does not reach people somewhere else", async () => {
    const theirs = { name: other.name, email: other.email, role: "lead" };
    for (const work of [
      changePerson(db, lead, other.userId, theirs),
      setAccess(db, lead, other.userId, false),
      givePassword(db, lead, other.userId),
    ])
      expect(await problem(work)).toContain("do not have access");
    for (const work of [
      changePerson(db, analyst, lead.userId, theirs),
      setAccess(db, analyst, lead.userId, false),
      givePassword(db, analyst, lead.userId),
      peopleHere(db, analyst),
    ])
      expect(await problem(work)).toBe(LEADS);
  });

  it("signs somebody out at once when their access is turned off, and keeps what they did", async () => {
    await session(analyst.userId);
    await setAccess(db, lead, analyst.userId, false);
    expect([await sessions(analyst.userId), await viewerIn(db, analyst.userId)]).toEqual([0, null]);
    expect((await peopleHere(db, lead)).at(-1)).toMatchObject({ id: analyst.userId, off: expect.any(Date) });
    expect(await problem(givePassword(db, lead, analyst.userId))).toContain("Turn it on first");
    await setAccess(db, lead, analyst.userId, true);
    expect(await booksFor(db, analyst)).toHaveLength(1);
  });

  it("checks again that whoever asks is still a lead", async () => {
    const { email } = await addPerson(db, lead, { ...ADA, role: "lead" }),
      ada = (await viewerIn(db, await idOf(email)))!;
    await setAccess(db, lead, ada.userId, false);
    // Ada's page was still open.
    expect(await problem(setAccess(db, ada, lead.userId, false))).toBe(LEADS);
    expect(await viewerIn(db, lead.userId)).not.toBeNull();
  });
});

describe("a login that several people use", () => {
  beforeEach(() => vi.stubEnv("SHARED_LOGINS", `someone@else.example, ${lead.email.toUpperCase()},${analyst.email}`));
  afterEach(() => vi.unstubAllEnvs());
  it("stays as it is, so nobody can lock the others out", async () => {
    const say = "Several people use this login, so it stays as it is. Add a person to try this with.",
      x = { name: "Mine now", email: "mine@bas-finance.example", role: "lead" },
      me = { ...lead, sessionId: await session(lead.userId) };
    const all = [
      changePerson(db, lead, analyst.userId, x),
      changePerson(db, lead, lead.userId, x),
      setAccess(db, lead, analyst.userId, false),
      givePassword(db, lead, analyst.userId),
      changePassword(db, me, { current: "x", password: "river stone lamp 47", again: "river stone lamp 47" }),
    ];
    expect(await Promise.all(all.map(problem))).toEqual(all.map(() => say));
    expect((await peopleHere(db, lead)).map((p) => p.shared)).toEqual([true, true]);
  });

  it("can add people, who are not shared, and removes nothing from the portfolio everyone uses", async () => {
    const { email } = await addPerson(db, lead, { ...ADA, companies: [alpha] });
    expect(await setAccess(db, lead, await idOf(email), false)).toBe("Ada Obi");
    expect(await problem(removeCompany(db, lead, alpha))).toContain("Make a portfolio of your own");
    expect(await booksFor(db, lead)).toHaveLength(2);
    const mine = (await viewerIn(db, lead.userId, await makeWorkspace(db, lead, { name: "Mine" })))!;
    await addAccount(db, mine, {
      companyId: "new",
      companyName: "Cedar Mills",
      bank: "new",
      bankName: "Coastal",
      last4: "4821",
      opening: "1,000,000",
      openedOn: "2027-01-01",
      floor: "0",
      large: "0",
    });
    const [{ id }] = await booksFor(db, mine);
    expect(await removeCompany(db, mine, id)).toBe("Cedar Mills");
  });
});

describe("passwords", () => {
  const NEW = "river stone lamp 47";
  it("gives someone who forgot theirs a new one, and ends the wait after too many tries", async () => {
    await session(analyst.userId);
    for (let i = 0; i < 5; i++) await startAttempt(db, analyst.email, "10.0.0.1");
    await expect(startAttempt(db, analyst.email, "10.0.0.1")).rejects.toThrow("Too many attempts");
    const { password } = await givePassword(db, lead, analyst.userId);
    expect(await works(analyst.userId, password)).toBe(true);
    expect(await sessions(analyst.userId)).toBe(0);
    expect((await viewerIn(db, analyst.userId))!.mustChange).toBe(true);
    await expect(startAttempt(db, analyst.email, "10.0.0.1")).resolves.toBeTruthy();
  });

  it("is changed by whoever has it, and signs them out everywhere else", async () => {
    const { password } = await givePassword(db, lead, analyst.userId),
      sessionId = await session(analyst.userId);
    await session(analyst.userId);
    const me = { ...(await viewerIn(db, analyst.userId))!, sessionId };
    // The first time, the one they were given is not asked for again.
    await changePassword(db, me, { password: NEW, again: NEW });
    expect([await works(me.userId, NEW), await works(me.userId, password)]).toEqual([true, false]);
    expect((await viewerIn(db, me.userId))!.mustChange).toBe(false);
    expect((await db.select().from(s.session)).map((x) => x.id)).toEqual([sessionId]);

    // From then on it is, whatever the page that was sent says.
    const next = "another good one 12";
    expect(await problem(changePassword(db, me, { password: next, again: next }))).toBe("current");
    expect(await problem(changePassword(db, me, { current: "wrong", password: next, again: next }))).toBe("current");
    await changePassword(db, me, { current: NEW, password: next, again: next });
    expect(await works(me.userId, next)).toBe(true);
  });

  it("refuses weak ones", async () => {
    await givePassword(db, lead, analyst.userId);
    const me = { ...(await viewerIn(db, analyst.userId))!, sessionId: await session(analyst.userId) },
      say = (password: string, again = password) => problem(changePassword(db, me, { password, again }));
    expect(await say("short")).toBe("password");
    expect(await say("aaaaaaaaaaaaaaa")).toBe("password");
    expect(await say(`my ${analyst.email}!`)).toBe("password");
    expect(await say("x".repeat(129))).toContain("password");
    expect(await say(NEW, `${NEW}!`)).toBe("again");
    await changePassword(db, me, { password: NEW, again: NEW });
    expect(await problem(changePassword(db, me, { current: NEW, password: NEW, again: NEW }))).toBe("password");
  });

  it("can sign out everywhere else", async () => {
    const here = await session(lead.userId);
    await session(lead.userId);
    await session(lead.userId);
    await session(analyst.userId);
    expect(await leaveOthers(db, lead.userId, here)).toBe(2);
    expect([await sessions(lead.userId), await sessions(analyst.userId)]).toEqual([1, 1]);
  });
});
