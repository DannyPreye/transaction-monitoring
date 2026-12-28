import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { clockKey } from "@/lib/clock-key";
import { connectMailbox, lookInside } from "@/server/mailbox";
import { letters, mailServer, type MailServer } from "./mail-server";
import { alertA, mailbox, world } from "./world";

vi.mock("server-only", () => ({}));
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
let server: MailServer, db: Awaited<ReturnType<typeof world>>["db"];
beforeEach(async () => {
  const made = await world();
  db = made.db;
  server = await mailServer({ address: ADDRESS, password: "right" });
  vi.stubEnv("MAILBOX_TEST_SERVER", `mail.company.example 127.0.0.1 ${server.port}`);
  vi.stubEnv("BETTER_AUTH_SECRET", SECRET);
  vi.stubGlobal("__waterlineDb", Promise.resolve(db));
  const { ticket } = await lookInside(db, made.lead, {
    address: ADDRESS,
    password: "right",
    provider: "other",
    server: "mail.company.example",
  });
  await connectMailbox(db, made.lead, { ticket, everyone: true, senders: [] });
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
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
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
  it("lets nobody in when the app has no secret", async () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "");
    for (const said of ["", "Bearer ", `Bearer ${await clockKey("x")}`]) expect((await ask(said)).status).toBe(404);
  });
});
