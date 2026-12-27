import { eq, sql } from "drizzle-orm";
import Papa from "papaparse";
import { describe, expect, it } from "vitest";
import * as s from "@/db/schema";
import { readAlert } from "@/lib/banks/read";
import { openFile, type Email } from "@/lib/mail";
import { parseAmount } from "@/lib/money";
import { traceOf } from "@/lib/trace";
import { cashNow } from "@/lib/words";
import { booksFor } from "@/server/books";
import { importFile } from "@/server/importing";
import { BANKS, bytes, file, hasDataset, MBOX, snapshot, world } from "./world";

/** Chance that is the same on every run, so that a failure can be looked into. */
function chance(seed: number) {
  const next = () => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648,
    upTo = (n: number) => Math.floor(next() * n);
  return { next, upTo, one: <T>(list: T[] | string) => list[upTo(list.length)] as T };
}
type Chance = ReturnType<typeof chance>;

const cut = (t: string, at: number, gone: number, put = "") => t.slice(0, at) + put + t.slice(at + gone);
/** Ways an email gets damaged: by a mail server, a bad export, a copy and paste, or somebody's hand. */
const DAMAGE: ((t: string, c: Chance) => string)[] = [
  (t, c) =>
    t
      .split("\n")
      .toSpliced(c.upTo(t.split("\n").length), 1)
      .join("\n"),
  (t, c) =>
    t
      .split("\n")
      .toSpliced(c.upTo(9), 0, c.one(t.split("\n")))
      .join("\n"),
  (t, c) => cut(t, c.upTo(t.length), 1 + c.upTo(6)),
  (t, c) =>
    cut(
      t,
      c.upTo(t.length),
      c.upTo(3),
      c.one([":", "\t", " ", "0", "9", ",", ".", "-", "₦", "\u00a0", "é", "\u0000", "<", "&"]),
    ),
  (t, c) => t.slice(0, c.upTo(t.length)),
  (t, c) => t.replace(/\d/g, (d) => (c.next() < 0.03 ? String(c.upTo(10)) : d)),
  (t) => t.toUpperCase(),
  (t) => t.replaceAll(": ", " :  "),
  (t) => t.replaceAll(" ", "\u00a0"),
  (t) => t.replaceAll("\n", "\r\n"),
  (t) => `> ${t.replaceAll("\n", "\n> ")}`,
  (t, c) => t.replace(/WAT/, c.one(["", "GMT", "XYZ", "+0100", "WAT WAT"])),
];
function damaged(emails: Email[], many: number, c: Chance): Email[] {
  return Array.from({ length: many }, (_, i) => {
    const e = { ...c.one<Email>(emails), messageId: `<damaged-${i}@synthetic.example>` };
    for (let n = c.upTo(4); n > 0; n--) e.body = c.one(DAMAGE)(e.body, c);
    if (c.next() < 0.05) e.sentAt = null;
    if (c.next() < 0.03) e.subject = c.one(DAMAGE)(e.subject, c);
    if (c.next() < 0.02) e.from = c.one(["", "nobody", "alerts@bank-c.example", "a@b@c", "Bank A Alerts"]);
    return e;
  });
}
const table = (emails: Email[]) =>
  bytes(
    Papa.unparse(
      emails.map((e) => ({
        "Message-ID": e.messageId,
        From: e.from,
        Date: e.sentAt?.toISOString() ?? "",
        Subject: e.subject,
        "Content-Type": e.html ? "text/html" : "text/plain",
        Body: e.body,
      })),
    ),
  );

describe.skipIf(!hasDataset)("damaged emails", () => {
  it("are read whole or not at all: 10,000 of them", async () => {
    const { emails } = await openFile(file(MBOX)),
      results: Record<string, number> = {};
    for (const e of damaged(emails, 10_000, chance(1))) {
      const { result, parts } = readAlert(e, BANKS),
        { text, marks } = traceOf(e);
      results[result] = (results[result] ?? 0) + 1;
      if (result !== "alert" && result !== "failed") continue;
      // What is recorded is complete, and stands in the email in so many words.
      expect(
        Object.entries(parts).filter(([k, v]) => v === null && !["about", "party", "balance"].includes(k)),
      ).toEqual([]);
      const m = marks.find((x) => x.field === "amount")!;
      expect(parseAmount(text.slice(m.start, m.end))).toEqual({ ok: true, kobo: parts.amount });
      expect(parts.amount).toBeGreaterThan(0);
    }
    expect(Object.keys(results).sort()).toEqual(["alert", "failed", "held", "notice"]);
  });
  it("never upset the books, whatever order they come in", async () => {
    const { emails } = await openFile(file(MBOX));
    for (const seed of [2, 3, 4]) {
      const list = damaged(emails, 300, chance(seed)),
        { db, lead } = await world(),
        first = await importFile(db, lead, "damaged.csv", table(list)),
        want = await snapshot(db, lead);
      expect(Object.values(first.counts).reduce((a, n) => a + n, 0)).toBe(300);
      for (const b of await booksFor(db, lead)) {
        const [{ net }] = await db
          .select({ net: sql<string>`coalesce(sum(case kind when 'credit' then amount else -amount end), 0)` })
          .from(s.transactions)
          .where(eq(s.transactions.companyId, b.id));
        expect(cashNow(b)).toBe(b.opening + Number(net));
      }
      const again = await importFile(db, lead, "damaged.csv", table(list));
      expect(again.counts.repeat + again.counts.unreadable).toBe(300);
      expect(await snapshot(db, lead)).toEqual(want);

      const other = await world();
      await importFile(other.db, other.lead, "backwards.csv", table(list.toReversed()));
      expect(await snapshot(other.db, other.lead), `seed ${seed}`).toEqual(want);
    }
  }, 120_000);
  it("cannot make it slow", async () => {
    const started = Date.now();
    for (const long of [
      "a:",
      " ",
      "<",
      "<b",
      "&#",
      "Amount: ",
      "> ",
      "9,",
      "\t",
      "From: ",
      "-----Forwarded message-----\n",
    ]) {
      const body = long.repeat(Math.ceil(400_000 / long.length));
      for (const html of [false, true]) {
        const e = { from: "alerts@bank-a.example", subject: body.slice(0, 5_000), html, body, sentAt: null };
        readAlert(e, BANKS);
        traceOf(e);
      }
    }
    const parts = `From x Thu Dec 31 12:00:00 2026\nFrom: a@b.example\nContent-Type: multipart/mixed; boundary=x\n\n`;
    expect((await openFile(bytes(parts + "--x\n".repeat(50_000)))).broken).toHaveLength(1);
    await openFile(bytes(parts + "--x\n".repeat(500)));
    expect(Date.now() - started).toBeLessThan(10_000);
  });
});
