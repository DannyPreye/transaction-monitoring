import { count, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { NO_MICROSOFT } from "@/lib/mailbox";
import { Refused, type Viewer } from "@/server/access";
import { booksFor } from "@/server/books";
import { completeHeld, readAgain } from "@/server/held";
import { importFile } from "@/server/importing";
import {
  connectMailbox,
  disconnectMailbox,
  lookInside,
  mailboxesFor,
  pauseMailbox,
  readDue,
  readMailbox,
} from "@/server/mailbox";
import { missingFrom } from "@/server/setup";
import { checked, letters, mailServer, type MailServer } from "./mail-server";
import { alertA, alertB, BANK_B, file, hasDataset, mailbox, MBOX, snapshot, world } from "./world";

const HOST = "mail.company.example",
  ADDRESS = "alerts@company.example",
  PASSWORD = 'abc "def" ₦ghi',
  FRIEND = "A Friend <friend@somewhere.example>";
let db: Db, lead: Viewer, analyst: Viewer, other: Viewer, server: MailServer;
beforeEach(async () => {
  ({ db, lead, analyst, other } = await world());
  server = await mailServer({ address: ADDRESS, password: PASSWORD });
  vi.stubEnv("MAILBOX_TEST_SERVER", `${HOST} 127.0.0.1 ${server.port}`);
  vi.stubEnv("BETTER_AUTH_SECRET", "a secret for the tests only, long enough to be one");
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  await server.close();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const SIGN_IN = { address: ADDRESS, password: PASSWORD, provider: "other", server: HOST };
const look = (x: object = {}, v = lead) => lookInside(db, v, { ...SIGN_IN, ...x });
/** Connects the inbox, and reads these senders or everybody. */
const connect = async (senders?: string[], v = lead) =>
  connectMailbox(db, v, { ticket: (await look({}, v)).ticket, everyone: !senders, senders: senders ?? [] });
const read = (id: string, v = lead) => readMailbox(db, v, id);
const BANK_A = "alerts@bank-a.example",
  B_ADDRESS = "notifications@bank-b.example";
const one = (
  ref: string,
  more: Partial<Parameters<typeof mailbox>[0]> = {},
  x: Partial<Parameters<typeof alertA>[0]> = {},
) =>
  letters(
    mailbox({
      id: `${ref}@x`,
      body: alertA({ ref, amount: "NGN 1,000,000.00", at: "28-Dec-2026 09:00", ...x }),
      ...more,
    }),
  )[0];
const row = async () => (await db.select().from(s.mailboxes))[0];
const emails = async () =>
  (await db.select({ from: s.emails.sender, result: s.emails.result, reason: s.emails.reason }).from(s.emails))
    .map((e) => [e.from.replace(/.*<|>/g, ""), e.result, e.reason].filter(Boolean).join(" "))
    .sort();
const imports = async () => (await db.select({ n: count() }).from(s.imports))[0].n;

describe("looking inside", () => {
  it("shows who writes there, and opens and keeps nothing", async () => {
    server.deliver([
      one("TXN301"),
      one("TXN302"),
      one("HB1", { from: BANK_B, subject: "Bank B notification" }),
      one("x1", { from: FRIEND, subject: "Dinner on Friday?" }),
      one("x2", { from: "Meridian Bank <no-reply@meridian.example>", subject: "Credit alert" }),
      one("x3", { from: "Ada <ada@bas-finance.example>", subject: "Fwd: Bank A Debit Alert" }),
      one("x4", { from: "Obi <obi@bas-finance.example>", subject: "Lunch" }),
      one("x5", { from: "Shop <news@shop.example>", subject: "New shoes" }),
    ]);
    server.folders["[Gmail]/Sent"] = { validity: 1, letters: [], marks: "\\HasNoChildren \\Sent" };
    server.folders["[Gmail]"] = { validity: 1, letters: [], marks: "\\Noselect" };
    server.folders['Entw&APw-rfe "alt"'] = { validity: 1, letters: [], counted: true };
    server.folders["Bank \\ alerts"] = { validity: 1, letters: [] };
    const steps: string[] = [],
      r = await lookInside(db, lead, SIGN_IN, (x) => steps.push(x.say));
    expect(r.folders.map((f) => f.name)).toEqual(["Inbox", "Bank \\ alerts", 'Entwürfe "alt"']);
    expect(r.writers.map((w) => [w.address, w.emails, w.bank, w.likely])).toEqual([
      [BANK_A, 2, "Bank A", true],
      [B_ADDRESS, 1, "Bank B", true],
      ["ada@bas-finance.example", 1, null, true],
      ["no-reply@meridian.example", 1, null, true],
      ["friend@somewhere.example", 1, null, false],
      ["news@shop.example", 1, null, false],
      ["obi@bas-finance.example", 1, null, false],
    ]);
    expect(r).toMatchObject({ emails: 8, looked: 8, folder: "INBOX", since: "2026-12-21" });
    expect(steps[0]).toBe(`Signing in to ${HOST}`);
    expect(server.opened).toEqual([]);
    expect(
      server.asked.filter(
        (c) => !/^(CAPABILITY|LOGIN|LIST|EXAMINE|UID SEARCH|UID FETCH .*HEADER\.FIELDS|LOGOUT)/.test(c),
      ),
    ).toEqual([]);
    expect([await db.select().from(s.mailboxes), await emails()]).toEqual([[], []]);
    // What goes to the browser does not have the password in it.
    expect(JSON.stringify(r)).not.toContain("def");
  });

  it("looks into another folder from another day, without the password", async () => {
    server.deliver([one("TXN301")], { folder: "Bank \\ alerts", day: "2026-12-01" });
    server.deliver([one("TXN302")], { folder: "Bank \\ alerts", day: "2026-12-24" });
    const first = await look(),
      then = await lookInside(db, lead, { ticket: first.ticket, folder: "Bank \\ alerts", since: "2026-12-10" });
    expect([first.emails, then.emails, then.folder, then.since]).toEqual([0, 1, "Bank \\ alerts", "2026-12-10"]);
  });

  it.each([
    [
      "a wrong password",
      { password: "nope" },
      /did not accept this address and password\. It said “Invalid credentials”\./,
    ],
    [
      "a server that is not there",
      { server: "mail.nowhere.example" },
      /no secure mail server at mail\.nowhere\.example/,
    ],
    ["no address", { address: "" }, /address of the mailbox/],
    ["an address on this computer", { server: "localhost" }, /name of the mail server/],
    ["a number for a server", { server: "10.0.0.1" }, /name of the mail server/],
    ["Microsoft", { address: "someone@outlook.com" }, new RegExp(NO_MICROSOFT.slice(0, 40))],
  ])("says what is wrong with %s, and keeps nothing", async (_, x, words) => {
    await expect(look(x)).rejects.toThrow(words);
    expect(await db.select().from(s.mailboxes)).toEqual([]);
  });

  it("knows whether the server checks who really sent an email", async () => {
    server.deliver([one("TXN301"), one("x1", { from: FRIEND })]);
    expect(await look()).toMatchObject({ checks: false });
    server.deliver([checked(one("TXN302"), "pass", "bank-a.example")]);
    expect(await look()).toMatchObject({ checks: true });
  });

  it("says so when the server has no room for one more", async () => {
    server.refuse = "[UNAVAILABLE] Too many simultaneous connections";
    await expect(look()).rejects.toThrow(/not taking sign-ins right now.*Too many simultaneous connections/);
    server.greeting = "* BYE Come back later";
    await expect(look()).rejects.toThrow(/not taking sign-ins right now.*Come back later/);
  });

  it("signs in to a server that has turned the usual way off", async () => {
    server.noLogin = true;
    server.deliver([one("TXN301")]);
    expect((await look()).emails).toBe(1);
    await expect(look({ password: "nope" })).rejects.toThrow("did not accept");
  });
});

describe("connecting", () => {
  it("is for leads, and what one person typed works for nobody else", async () => {
    server.deliver([one("TXN301")]);
    await expect(look({}, analyst)).rejects.toThrow("Only a monitoring lead");
    const { ticket } = await look(),
      with_ = (v: Viewer) => connectMailbox(db, v, { ticket, everyone: true, senders: [] });
    await expect(with_(analyst)).rejects.toThrow("Only a monitoring lead");
    await expect(with_(other)).rejects.toThrow("Sign in to the mailbox again");
    await expect(with_({ ...lead, institutionId: other.institutionId })).rejects.toThrow(
      "Sign in to the mailbox again",
    );
    await expect(connectMailbox(db, lead, { ticket: `${ticket}x`, everyone: true, senders: [] })).rejects.toThrow(
      Refused,
    );
    await expect(connectMailbox(db, lead, { ticket, everyone: false, senders: [] })).rejects.toThrow(
      "Tick at least one",
    );
    // Somebody who never wrote there cannot be slipped in.
    await expect(connectMailbox(db, lead, { ticket, everyone: false, senders: ["who@else.example"] })).rejects.toThrow(
      "Tick at least one",
    );
    vi.useFakeTimers({ now: Date.now() + 31 * 60_000, toFake: ["Date"] });
    await expect(with_(lead)).rejects.toThrow("Sign in to the mailbox again");
    vi.useRealTimers();
    expect(await row()).toBeUndefined();
  });

  it("keeps the password where nobody can read it", async () => {
    server.deliver([one("TXN301")]);
    await connect();
    const m = await row(),
      { rows } = (await db.execute("select row_to_json(m)::text as all from mailboxes m")) as {
        rows: { all: string }[];
      };
    expect(rows[0].all).toContain(ADDRESS);
    for (const text of [rows[0].all, JSON.stringify(await mailboxesFor(db, lead))]) {
      expect(text).not.toContain("def");
      expect(text).not.toContain(Buffer.from(PASSWORD).toString("base64url").slice(4, 14));
    }
    expect(JSON.stringify(await mailboxesFor(db, lead))).not.toContain(m.secret);
    // Moved to another server, it opens nothing, and nobody is asked with it.
    await db.update(s.mailboxes).set({ host: "elsewhere.example" });
    await expect(read(m.id)).rejects.toThrow(
      "The saved password cannot be opened any more. Connect the mailbox again.",
    );
    expect(await row()).toMatchObject({ stopped: true, busyUntil: null });
    expect(await mailboxesFor(db, analyst)).toEqual([]);
    expect(await mailboxesFor(db, other)).toEqual([]);
  });

  it("replaces what was there when the same folder is connected again", async () => {
    server.deliver([one("TXN301"), one("x", { from: FRIEND })]);
    const first = await connect([BANK_A]);
    await read(first);
    server.password = "a new one";
    await expect(read(first)).rejects.toThrow("did not accept");
    expect(await row()).toMatchObject({ stopped: true });
    const { ticket } = await look({ password: "a new one" });
    expect(await connectMailbox(db, lead, { ticket, everyone: false, senders: [BANK_A] })).toBe(first);
    expect(await row()).toMatchObject({ stopped: false, trouble: null, senders: [BANK_A] });
    expect(await read(first)).toMatchObject({ emails: 1, counts: { repeat: 1 }, importId: null });
    // Read twice, and still one email.
    expect(await row()).toMatchObject({ taken: 1 });
  });
});

describe("reading", () => {
  it.runIf(hasDataset)("finds the same in a mailbox as in a file of the same emails", async () => {
    server.deliver(letters(file(MBOX)));
    expect(server.folders.INBOX.letters).toHaveLength(200);
    const steps: string[] = [],
      r = await readMailbox(db, lead, await connect(), { say: (x) => steps.push(`${x.say} ${x.n ?? ""}`.trim()) });
    expect(r).toMatchObject({
      emails: 200,
      counts: { posted: 182, copy: 6, repeat: 5, held: 4, failed: 1, notice: 2 },
    });
    expect(steps[0]).toBe(`Signing in to ${HOST}`);
    expect(steps.at(-1)).toBe("Reading Inbox 200");
    const fromFile = await world();
    await importFile(fromFile.db, fromFile.lead, "all.mbox", file(MBOX));
    expect(await snapshot(db, lead)).toEqual(await snapshot(fromFile.db, fromFile.lead));
    // The other way round, the file brings nothing new either.
    expect((await importFile(db, lead, "all.mbox", file(MBOX))).counts).toMatchObject({ repeat: 200, posted: 0 });
    const again = await connect();
    expect(await read(again)).toMatchObject({ emails: 200, counts: { repeat: 200 }, importId: null });
    expect(await imports()).toBe(2);
  });

  it("opens emails from the chosen senders, and never anybody else's", async () => {
    const [a, , c] = server.deliver([
      one("TXN301"),
      one("TXN302", { from: FRIEND }),
      one("HB1", { from: BANK_B, body: alertB({ ref: "HB1", amount: "₦250,000.00", at: "23/12/2026 10:15 AM" }) }),
      one("TXN303", { from: "Bank A Offers <offers@bank-a.example>" }),
    ]);
    await read(await connect([BANK_A, B_ADDRESS]));
    expect(server.opened).toEqual([a, c]);
    expect(await emails()).toEqual([`${BANK_A} posted`, `${B_ADDRESS} posted`]);
    // An address that the same bank starts to use later is read. The one that was left out stays out.
    const { id } = await row(),
      [, e] = server.deliver([
        one("TXN304", { from: "Bank A Offers <offers@bank-a.example>" }),
        one("TXN305", { from: "Bank A <new@bank-a.example>" }),
        one("TXN306", { from: "Somebody new <new@somewhere.example>" }),
      ]);
    server.forget();
    await read(id);
    expect(server.opened).toEqual([e]);
    // The list of people who write there is kept nowhere.
    expect(JSON.stringify(await row())).not.toContain("somewhere.example");
    expect(server.asked.join("\n")).not.toMatch(/SELECT|STORE|COPY|MOVE|EXPUNGE|APPEND|DELETE|(?<!PEEK)\[\]/);
  });

  it("takes only what is new the next time", async () => {
    server.deliver([one("TXN301")]);
    const id = await connect([BANK_A]);
    expect(await read(id)).toMatchObject({ emails: 1, counts: { posted: 1 } });
    server.forget();
    expect(await read(id)).toMatchObject({ emails: 0, importId: null });
    expect(server.asked.some((c) => c.startsWith("UID FETCH"))).toBe(false);
    const [uid] = server.deliver([one("TXN302")]);
    expect(await read(id)).toMatchObject({ emails: 1, counts: { posted: 1 } });
    expect(server.opened).toEqual([uid]);
    expect([await imports(), (await row()).taken]).toEqual([2, 2]);
    // The server numbers the folder afresh: everything is looked at again, and nothing counts twice.
    server.folders.INBOX.validity = 2;
    server.folders.INBOX.letters.forEach((l) => (l.uid += 500));
    expect(await read(id)).toMatchObject({ emails: 2, counts: { repeat: 2, posted: 0 }, importId: null });
    expect([await imports(), (await row()).lastSeen]).toEqual([2, 502]);
    const alpha = (await booksFor(db, lead)).find((b) => b.name.startsWith("Alpha"))!;
    expect(alpha.entries.map((e) => e.reference)).toEqual(["TXN301", "TXN302"]);
  });

  it("goes on where it was when the connection breaks", async () => {
    server.deliver(Array.from({ length: 320 }, (_, i) => one(`TXN${1000 + i}`, {}, { amount: "NGN 1,000.00" })));
    const id = await connect([BANK_A]);
    server.hangUpAt = 300;
    await expect(read(id)).rejects.toThrow("stopped answering. Nothing is lost");
    expect(await row()).toMatchObject({ lastSeen: 300, taken: 300, stopped: false, busyUntil: null });
    expect((await emails()).length).toBe(300);
    server.hangUpAt = 0;
    server.forget();
    expect(await read(id)).toMatchObject({ emails: 20, counts: { posted: 20 } });
    expect(server.opened).toHaveLength(20);
    expect(await row()).toMatchObject({ lastSeen: 320, taken: 320, trouble: null });
    // Out of time counts as a break too, except that nothing is wrong.
    await db.update(s.mailboxes).set({ lastSeen: 0, checkedAt: null });
    expect(await readMailbox(db, lead, id, { until: 0 })).toMatchObject({ emails: 0, left: 320 });
    expect(await row()).toMatchObject({ checkedAt: null, trouble: null, busyUntil: null });
  });

  it("saves large emails before many of them are in memory", async () => {
    const attached = `\n${"QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVphYmNkZWZnaGlqa2xtbm9wcXJzdHV2d3h5\n".repeat(5_800)}`;
    server.deliver(
      Array.from({ length: 30 }, (_, i) => {
        const [top, ...body] = one(`TXN${1000 + i}`, {}, { amount: "NGN 1,000.00" }).split("\n\n");
        return `${top.replace(/Content-Type:.*/, 'Content-Type: multipart/mixed; boundary="b"')}\n\n--b\nContent-Type: text/plain\n\n${body.join("\n\n")}\n--b\nContent-Type: application/pdf\nContent-Transfer-Encoding: base64\nContent-Disposition: attachment; filename="statement.pdf"\n${attached}\n--b--\n`;
      }),
    );
    const id = await connect([BANK_A]);
    server.hangUpAt = 25;
    await expect(read(id)).rejects.toThrow("Nothing is lost");
    expect(await row()).toMatchObject({ lastSeen: 25, taken: 25 });
    server.hangUpAt = 0;
    expect(await read(id)).toMatchObject({ emails: 5, counts: { posted: 5 } });
    expect(await row()).toMatchObject({ lastSeen: 30, taken: 30 });
    expect(await emails()).toEqual(Array(30).fill(`${BANK_A} posted`));
  });

  it("has one reader at a time", async () => {
    server.deliver([one("TXN301")]);
    const id = await connect([BANK_A]),
      both = await Promise.allSettled([read(id), read(id)]);
    expect(both.map((b) => b.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await emails()).toEqual([`${BANK_A} posted`]);
    await expect(read(id, other)).rejects.toThrow("That mailbox does not exist");
    await expect(read("nonsense")).rejects.toThrow("That mailbox does not exist");
  });
});

describe("an email that may be a fake", () => {
  const FAKE = "The mail server that took it in could not confirm that bank-a.example sent it, so it may be a fake.";
  it("waits for a person, and changes no figure until then", async () => {
    server.deliver([
      checked(one("TXN301"), "pass", "bank-a.example"),
      checked(one("TXN302", {}, { amount: "NGN 90,000,000.00", kind: "CREDIT" }), "fail", "bank-a.example"),
      checked(one("TXN303", {}, { acct: "9999" }), "fail", "bank-a.example"),
    ]);
    const r = await look();
    expect(r.writers[0]).toMatchObject({ address: BANK_A, doubt: false });
    await read(await connectMailbox(db, lead, { ticket: r.ticket, everyone: false, senders: [BANK_A] }));
    expect(await emails()).toEqual([`${BANK_A} held account`, `${BANK_A} held sender`, `${BANK_A} posted`]);
    const [, fake] = await db.select().from(s.emails).orderBy(s.emails.messageId);
    expect(fake).toMatchObject({ unproven: true, why: FAKE });
    const alpha = async () =>
      (await booksFor(db, lead)).find((b) => b.name.startsWith("Alpha"))!.entries.map((e) => e.reference);
    expect(await alpha()).toEqual(["TXN301"]);
    // Nobody is asked to add the account that only a fake mentions, and reading it again changes nothing.
    expect((await missingFrom(db, lead)).accounts).toEqual([]);
    await db.transaction((tx) =>
      readAgain(tx as unknown as Db, { id: lead.institutionId, domain: "bas-finance.example" }),
    );
    expect(await alpha()).toEqual(["TXN301"]);
    const [{ accountId }] = await db.select().from(s.transactions);
    await completeHeld(db, lead, fake.id, { accountId, why: "Checked the bank statement" });
    expect(await alpha()).toEqual(["TXN301", "TXN302"]);
  });

  it("is accepted when somebody ticked a sender that can never be confirmed there", async () => {
    server.deliver([checked(one("TXN301"), "fail", "bank-a.example")]);
    expect((await look()).writers[0]).toMatchObject({ doubt: true });
    const id = await connect([BANK_A]);
    await read(id);
    expect(await emails()).toEqual([`${BANK_A} posted`]);
    // With everybody let in, nobody has vouched for anyone.
    await db.delete(s.transactions);
    await db.delete(s.emails);
    await read(await connect());
    expect(await emails()).toEqual([`${BANK_A} held sender`]);
  });
});

describe("by itself", () => {
  it("reads every mailbox that is due, and a broken one holds up no other", async () => {
    server.deliver([one("TXN301")]);
    const mine = await connect([BANK_A]),
      theirs = await connect(undefined, other);
    await db.update(s.mailboxes).set({ host: "mail.gone.example" }).where(eq(s.mailboxes.id, mine));
    // Sealed for the old server, so this one is refused before anybody is called.
    expect(await readDue(db, { minutes: 30 })).toMatchObject({ failed: 1, read: [{ emails: 1 }] });
    const all = await db.select().from(s.mailboxes);
    expect(all.find((m) => m.id === mine)).toMatchObject({ stopped: true });
    expect(all.find((m) => m.id === theirs)).toMatchObject({ stopped: false, taken: 1 });
    const [log] = await db.select().from(s.activity).where(eq(s.activity.action, "import"));
    expect(log).toMatchObject({
      actorId: null,
      institutionId: other.institutionId,
      summary: `Read ${ADDRESS}: 1 new transaction, 0 copies, 0 held`,
    });
    const [i] = await db.select().from(s.imports);
    expect(i).toMatchObject({ importedBy: null, format: "mailbox", fileName: ADDRESS });
    // Read a moment ago, so not again, and a wrong password is not tried over and over.
    server.forget();
    expect(await readDue(db, { minutes: 30 })).toEqual({ read: [], failed: 0 });
    expect(await readDue(db, { minutes: 0, institutionId: lead.institutionId })).toEqual({ read: [], failed: 0 });
    expect(server.asked).toEqual([]);
  });

  it("stops when it is paused, and forgets the password when it is disconnected", async () => {
    server.deliver([one("TXN301")]);
    const id = await connect([BANK_A]);
    await read(id);
    for (const v of [analyst, other]) {
      await expect(pauseMailbox(db, v, id, true)).rejects.toThrow();
      await expect(disconnectMailbox(db, v, id)).rejects.toThrow();
    }
    await pauseMailbox(db, lead, id, true);
    server.deliver([one("TXN302")]);
    expect(await readDue(db, { minutes: 0 })).toEqual({ read: [], failed: 0 });
    await pauseMailbox(db, lead, id, false);
    expect(await readDue(db, { minutes: 0 })).toMatchObject({ read: [{ emails: 1 }] });
    await disconnectMailbox(db, lead, id);
    expect(await db.select().from(s.mailboxes)).toEqual([]);
    expect(await emails()).toEqual([`${BANK_A} posted`, `${BANK_A} posted`]);
    const log = (await db.select().from(s.activity)).map((a) => a.summary);
    expect(log).toContain(`Connected the mailbox ${ADDRESS}: Inbox, 1 sender, since 21 Dec 2026`);
    expect(log).toContain(`Disconnected the mailbox ${ADDRESS}, and deleted its password`);
    await expect(read(id)).rejects.toThrow("That mailbox does not exist");
  });
});
