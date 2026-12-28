import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { clockKey, NOTE } from "@/lib/clock";
import { connectMailbox, disconnectMailbox, lookInside, pauseMailbox } from "@/server/mailbox";
import { letters, mailServer, type MailServer } from "./mail-server";
import { alertA, mailbox, world } from "./world";

vi.mock("server-only", () => ({}));
/** Cloudflare's small store, where a test puts one. */
const here = vi.hoisted(() => ({ notes: null as { put: unknown; delete: unknown } | null }));
vi.mock("@/lib/cloudflare", async (real) => ({
  ...(await real<typeof import("@/lib/cloudflare")>()),
  cloudflare: () => here.notes && { env: { NOTES: here.notes }, ctx: { waitUntil() {} } },
}));
const SECRET = "a secret for the tests only, long enough to be one",
  ADDRESS = "alerts@company.example",
  ask = async (authorization?: string) => {
    const { POST } = await import("@/app/api/mailbox/scheduled/route");
    return POST(
      new Request("http://localhost/api/mailbox/scheduled", {
        method: "POST",
        headers: { ...(authorization && { authorization }) },
      }),
    );
  };
let server: MailServer, id: string, connect: () => Promise<string>;
let db: Awaited<ReturnType<typeof world>>["db"], lead: Awaited<ReturnType<typeof world>>["lead"];
beforeEach(async () => {
  ({ db, lead } = await world());
  server = await mailServer({ address: ADDRESS, password: "right" });
  vi.stubEnv("MAILBOX_TEST_SERVER", `mail.company.example 127.0.0.1 ${server.port}`);
  vi.stubEnv("BETTER_AUTH_SECRET", SECRET);
  vi.stubGlobal("__waterlineDb", Promise.resolve(db));
  connect = async () => {
    const { ticket } = await lookInside(db, lead, {
      address: ADDRESS,
      password: "right",
      provider: "other",
      server: "mail.company.example",
    });
    return connectMailbox(db, lead, { ticket, everyone: true, senders: [] });
  };
  id = await connect();
  server.deliver(
    letters(
      mailbox({
        id: "one@bank",
        body: alertA({ ref: "TXN901", amount: "NGN 1,000,000.00", at: "28-Dec-2026 09:00" }),
      }),
    ),
  );
  server.forget();
});
afterEach(async () => {
  await server.close();
  here.notes = null;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the app's own clock", () => {
  it("shows a key that only the app can make", async () => {
    const key = await clockKey(SECRET);
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(await clockKey(SECRET)).toBe(key);
    expect(await clockKey(`${SECRET}.`)).not.toBe(key);
  });
  it("has the mailboxes read, and nobody else can", async () => {
    const key = await clockKey(SECRET);
    for (const wrong of [
      undefined,
      "",
      "Bearer ",
      `Bearer ${"0".repeat(64)}`,
      key,
      `Bearer ${SECRET}`,
      `Bearer ${key}0`,
    ]) {
      const res = await ask(wrong);
      expect(res.status, String(wrong)).toBe(404);
      expect(await res.json()).toEqual({ error: "Not found." });
    }
    expect(server.asked).toEqual([]);
    const res = await ask(`Bearer ${key}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ mailboxes: 1, emails: 1, failed: 0 });
    expect(await db.select({ reference: s.transactions.reference }).from(s.transactions)).toEqual([
      { reference: "TXN901" },
    ]);
    // Read a moment ago, so not again.
    expect(await (await ask(`Bearer ${key}`)).json()).toEqual({ mailboxes: 0, emails: 0, failed: 0 });
  });
  it("finds a note for as long as there is a mailbox to read, so the database can sleep without one", async () => {
    const notes = new Map<string, string>(),
      asked = async () => (await ask(`Bearer ${await clockKey(SECRET)}`)).status;
    here.notes = {
      put: async (name: string, text: string) => void notes.set(name, text),
      delete: async (name: string) => void notes.delete(name),
    };
    await connect();
    expect([...notes.keys()]).toEqual([NOTE]);
    expect(await asked()).toBe(200);
    expect(notes.size).toBe(1);
    // Paused, disconnected, or with a password that is wrong: nothing to come back for.
    await pauseMailbox(db, lead, id, true);
    expect(await asked()).toBe(200);
    expect(notes.size).toBe(0);
    await pauseMailbox(db, lead, id, false);
    expect(notes.size).toBe(1);
    server.password = "changed";
    await db.update(s.mailboxes).set({ checkedAt: null });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await asked()).toBe(200);
    expect(notes.size).toBe(0);
    server.password = "right";
    await connect();
    expect(notes.size).toBe(1);
    await disconnectMailbox(db, lead, id);
    expect(await asked()).toBe(200);
    expect(notes.size).toBe(0);
  });
  it("is no reason for a mailbox not to be connected when the note cannot be left", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    here.notes = {
      put: async () => {
        throw new Error("the store is down");
      },
      delete: async () => {},
    };
    expect(await connect()).toBe(id);
    expect(log).toHaveBeenCalledTimes(1);
  });
  it("lets nobody in when the app has no secret", async () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "");
    for (const said of ["", "Bearer ", `Bearer ${await clockKey("x")}`]) expect((await ask(said)).status).toBe(404);
  });
});
