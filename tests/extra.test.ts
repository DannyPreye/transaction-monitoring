import { and, eq, isNull } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import * as s from "@/db/schema";
import type { Db } from "@/db";
import { limitsSchema, withDefaults } from "@/lib/limits";
import type { Viewer } from "@/server/access";
import { addNote, alertFor, moveAlerts, setLimits, toggleAction } from "@/server/alerts";
import { booksFor } from "@/server/books";
import { addAccount } from "@/server/accounts";
import { bornOut, completeHeld, dismissHeld, evidence, replaceWithHeld, undoSettled } from "@/server/held";
import { importFile } from "@/server/importing";
import { alertA, alertB, BANK_B, mailbox, snapshot, world } from "./world";

let db: Db, lead: Viewer, analyst: Viewer, other: Viewer;
beforeEach(async () => ({ db, lead, analyst, other } = await world()));
const book = async (name = "Alpha", v = lead) => (await booksFor(db, v)).find((b) => b.name.startsWith(name))!;
const closing = async (name = "Alpha") => {
  const b = await book(name);
  return (b.entries.at(-1)?.total ?? b.opening) / 100;
};
const held = async () => db.select().from(s.emails).where(eq(s.emails.result, "held"));
const live = (rule?: string) =>
  db
    .select()
    .from(s.alerts)
    .where(and(isNull(s.alerts.withdrawnAt), rule ? eq(s.alerts.rule, rule) : undefined));
const send = (...mails: Parameters<typeof mailbox>) => importFile(db, lead, "extra.mbox", mailbox(...mails));

describe("more emails", () => {
  it("adds new ones to what is there", async () => {
    await send({ body: alertA({ ref: "TXN101", amount: "NGN 1,000,000.00", at: "02-Jan-2027 09:00" }) });
    expect(await closing()).toBe(7_000_000);
    const r = await send(
      { body: alertA({ ref: "TXN102", amount: "NGN 500,000.00", at: "02-Jan-2027 10:00", kind: "CREDIT" }) },
      { from: BANK_B, body: alertB({ ref: "HB101", amount: "₦250,000.00", at: "02/01/2027 10:15 AM" }) },
    );
    expect(r.counts.posted).toBe(2);
    expect([await closing(), await closing("Horizon")]).toEqual([7_500_000, 14_750_000]);
  });

  it("puts a late email in its place and corrects everything after it", async () => {
    await send(
      { body: alertA({ ref: "TXN101", amount: "NGN 6,500,000.00", at: "22-Dec-2026 09:00" }) },
      { body: alertA({ ref: "TXN103", amount: "NGN 100,000.00", at: "24-Dec-2026 09:00" }) },
    );
    expect((await live("low-balance")).length).toBe(1);
    // It arrives last, but it happened first, so cash was never below the minimum.
    await send({
      body: alertA({ ref: "TXN100", amount: "NGN 5,000,000.00", at: "21-Dec-2026 15:00", kind: "CREDIT" }),
      sent: "2027-01-05T08:00:00Z",
    });
    const b = await book();
    expect(b.entries.map((e) => [e.reference, e.total / 100])).toEqual([
      ["TXN100", 13_000_000],
      ["TXN101", 6_500_000],
      ["TXN103", 6_400_000],
    ]);
    expect(await live("low-balance")).toEqual([]);
  });

  it("counts a transaction once, however many emails mention it", async () => {
    const body = alertA({ ref: "TXN101", amount: "NGN 1,000,000.00", at: "02-Jan-2027 09:00" });
    const forward = `FYI\n\n---------- Forwarded message ----------\nFrom: Bank A Alerts <alerts@bank-a.example>\nDate: Sat, 2 Jan 2027 09:02:00 +0100\nSubject: Alert\n\n${body}\nAvailable Balance: NGN 7,000,000.00`;
    await send({
      id: "f@x",
      from: "Officer <officer@bas-finance.example>",
      subject: "Fwd: Alert",
      body: forward,
      sent: "2027-01-02T09:00:00Z",
    });
    const r = await send({ id: "a@x", body }, { id: "b@x", body }, { id: "a@x", body });
    expect(r.counts).toMatchObject({ posted: 0, copy: 2, repeat: 1 });
    const [t] = await db.select().from(s.transactions).innerJoin(s.emails, eq(s.emails.id, s.transactions.emailId));
    expect(await closing()).toBe(7_000_000);
    // The balance came with the forwarded copy, and the bank's own email took over as the source.
    expect([t.transactions.reported, t.emails.forwardedBy]).toEqual([700_000_000, null]);
  });

  it("treats two payments of the same amount in the same minute as two, when the references differ", async () => {
    const same = { amount: "NGN 1,000,000.00", at: "02-Jan-2027 09:00" };
    await send({ body: alertA({ ref: "TXN101", ...same }) }, { body: alertA({ ref: "TXN102", ...same }) });
    expect(await closing()).toBe(6_000_000);
  });

  it("holds the ones it cannot trust, and moves no money for them", async () => {
    const at = "02-Jan-2027 09:00";
    const r = await send(
      { body: alertA({ ref: "TXN101", amount: "NGN 1,000,000.00", at }) },
      { body: alertA({ ref: "TXN101", amount: "NGN 1,200,000.00", at }), sent: "2027-01-03T08:00:00Z" },
      { body: alertA({ ref: "TXN102", amount: "USD 5,000.00", at }) },
      { body: alertA({ ref: "TXN103", amount: "NGN 90,000.00", at, acct: "4444" }) },
      { body: alertA({ ref: "TXN104", amount: "NGN 90,000.00", at: "15-Dec-2026 09:00" }) },
      { body: alertA({ ref: "TXN105", amount: "NGN 90,000.00", at }), from: "Bank C <alerts@bank-c.example>" },
      { body: alertA({ ref: "TXN106", amount: "NGN 90,000.00", at, status: "PENDING" }) },
      { body: "Your statement is ready.", subject: "Statement" },
    );
    expect(r.counts).toMatchObject({ posted: 1, held: 6, notice: 1 });
    expect((await held()).map((h) => `${h.parts.reference} ${h.reason}`).sort()).toEqual([
      "TXN101 conflict",
      "TXN102 currency",
      "TXN103 account",
      "TXN104 early",
      "TXN105 sender",
      "TXN106 status",
    ]);
    expect(await closing()).toBe(7_000_000);
  });

  it("does not trust a forward from outside, or a bank's text pasted by a stranger", async () => {
    const body = `---------- Forwarded message ----------\nFrom: Bank A Alerts <alerts@bank-a.example>\nSubject: Alert\n\n${alertA({ ref: "TXN101", amount: "NGN 9,000,000.00", at: "02-Jan-2027 09:00", kind: "CREDIT" })}`;
    const r = await send({ from: "Someone <someone@elsewhere.example>", subject: "Fwd: Alert", body });
    expect(r.counts).toMatchObject({ posted: 0, held: 1 });
    expect(await closing()).toBe(8_000_000);
  });

  it("keeps failed payments out of the sums, and raises an alert", async () => {
    await send({
      body: alertA({
        ref: "TXN101",
        amount: "NGN 9,000,000.00",
        at: "02-Jan-2027 09:00",
        status: "FAILED - insufficient funds",
      }),
    });
    expect(await closing()).toBe(8_000_000);
    const [a] = await live("failed-payment");
    expect(a).toMatchObject({ severity: "critical" });
    expect(a.why).toContain("₦1,000,000 less than it tried to pay");
    // The bank then takes the payment at the second try, with the same reference.
    await send({ body: alertA({ ref: "TXN101", amount: "NGN 9,000,000.00", at: "03-Jan-2027 09:00" }) });
    expect(await closing()).toBe(-1_000_000);
  });

  it("notices when the bank's balance and ours part ways", async () => {
    await send(
      {
        body: alertA({
          ref: "TXN101",
          amount: "NGN 1,000,000.00",
          at: "02-Jan-2027 09:00",
          balance: "NGN 7,000,000.00",
        }),
      },
      {
        body: alertA({
          ref: "TXN103",
          amount: "NGN 1,000,000.00",
          at: "02-Jan-2027 11:00",
          balance: "NGN 5,500,000.00",
        }),
      },
    );
    expect((await live("bank-gap"))[0]).toMatchObject({
      severity: "high",
      ongoing: true,
      title: "The bank reports ₦500,000 less than estimated",
    });
    await send({ body: alertA({ ref: "TXN102", amount: "NGN 500,000.00", at: "02-Jan-2027 10:00" }) });
    expect(await live("bank-gap")).toEqual([]);
  });

  it("raises falling income only once a day is over", async () => {
    const day = (d: number, amount: string) => ({
      body: alertA({ ref: `TXN2${d}`, amount, at: `${d}-Dec-2026 10:00`, kind: "CREDIT" }),
    });
    await send(
      ...[21, 22, 23].map((d) => day(d, "NGN 2,000,000.00")),
      ...[24, 25, 26].map((d) => day(d, "NGN 500,000.00")),
    );
    expect(await live("income-fall")).toEqual([]);
    await send(day(27, "NGN 100,000.00"));
    expect((await live("income-fall"))[0]).toMatchObject({ title: "Inflows fell by 75%", severity: "high" });
  });

  describe("a payment unlike the ones before", () => {
    // The large transfer threshold here is ₦5,000,000, so amounts under ₦500,000 are left out.
    const pay = (n: number, to: string, amount: string, kind: "DEBIT" | "CREDIT" = "DEBIT") => ({
        body: alertA({ ref: `TXN4${n}`, amount: `NGN ${amount}`, at: `02-Jan-2027 09:${n}`, about: to, kind }),
      }),
      earlier = [10, 11, 12].map((n) => pay(n, "Transfer to Harbour Freight Ltd", "300,000.00"));

    it("is raised above the threshold, not at it, and only after three", async () => {
      await send(...earlier.slice(0, 2), pay(13, "Transfer to Harbour Freight Ltd", "300,000.00"));
      await send(pay(14, "Transfer to Harbour Freight Ltd", "600,000.00"));
      expect(await live("unlike-before")).toEqual([]);
      await send(pay(15, "Transfer to HARBOUR FREIGHT LTD", "1,200,000.01"));
      expect(await live("unlike-before")).toMatchObject([
        {
          severity: "watch",
          title: "₦1,200,000.01 to HARBOUR FREIGHT LTD is 2.0 times the most before",
          why: "The 4 earlier payments to HARBOUR FREIGHT LTD averaged ₦375,000, and none was over ₦600,000. TXN415 is 2.0 times that.",
        },
      ]);
    });

    it("needs three earlier ones of the same kind, with the same counterparty", async () => {
      await send(
        ...earlier.slice(0, 2),
        pay(13, "Transfer from Harbour Freight Ltd", "300,000.00", "CREDIT"),
        pay(14, "Transfer to Another Company Ltd", "300,000.00"),
        pay(15, "Transfer to Harbour Freight Ltd", "2,000,000.00"),
      );
      expect(await live("unlike-before")).toEqual([]);
    });

    it("leaves out amounts that do not matter, and follows the company's own threshold", async () => {
      const small = [10, 11, 12].map((n) => pay(n, "Transfer to Harbour Freight Ltd", "1,000.00"));
      await send(...small, pay(13, "Transfer to Harbour Freight Ltd", "499,999.99"));
      expect(await live("unlike-before")).toEqual([]);
      await send(pay(14, "Transfer to Harbour Freight Ltd", "1,250,000.00"));
      expect(await live("unlike-before")).toHaveLength(1);
      const [c] = await db.select().from(s.companies).where(eq(s.companies.name, "Alpha Commodities"));
      await setLimits(db, lead, c.id, { ...withDefaults(c.limits), unlikeTimes: 3 });
      expect(await live("unlike-before")).toEqual([]);
    });
  });

  it("never takes payments with no name for one counterparty", async () => {
    const pay = (n: number, about: string, amount: string) => ({
      body: alertA({ ref: `TXN5${n}`, amount: `NGN ${amount}`, at: `02-Jan-2027 09:${n}`, about }),
    });
    await send(
      ...[10, 11, 12].map((n) => pay(n, "NIP TRANSFER", "600,000.00")),
      pay(13, "Transfer", "2,500,000.00"),
      pay(14, "NIP Transfer", "2,500,000.00"),
    );
    expect(await live("one-payee")).toEqual([]);
    expect(await live("unlike-before")).toEqual([]);
  });

  it("saves nothing at all when something goes wrong half way", async () => {
    const before = await snapshot(db, lead);
    await expect(
      importFile(
        {
          ...db,
          transaction: (run: (tx: unknown) => unknown) =>
            db.transaction(async (tx) => {
              await run(tx);
              throw new Error("dropped");
            }),
        } as unknown as Db,
        lead,
        "x.mbox",
        mailbox({ body: alertA({ ref: "TXN101", amount: "NGN 1.00", at: "02-Jan-2027 09:00" }) }),
      ),
    ).rejects.toThrow("dropped");
    expect(await snapshot(db, lead)).toEqual(before);
    expect(await db.select().from(s.imports)).toEqual([]);
  });
});

describe("held emails", () => {
  it("reads waiting emails again when their account is added", async () => {
    await send(
      { body: alertA({ ref: "TXN201", amount: "NGN 90,000.00", at: "02-Jan-2027 09:00", acct: "4444" }) },
      {
        body: alertA({ ref: "TXN202", amount: "NGN 10,000.00", at: "02-Jan-2027 10:00", acct: "4444", kind: "CREDIT" }),
      },
    );
    const input = {
      companyId: "new",
      companyName: "Delta Foods",
      bank: "Bank A",
      last4: "4444",
      opening: "500,000",
      openedOn: "2026-12-21",
      floor: "450,000",
      large: "1,000,000",
    };
    expect(await addAccount(db, lead, input)).toMatchObject({ company: "Delta Foods", read: 2 });
    expect(await closing("Delta")).toBe(420_000);
    expect((await live("low-balance")).length).toBe(1);
    expect(await held()).toEqual([]);
    await expect(addAccount(db, lead, { ...input, companyName: "Other" })).rejects.toThrow(
      "already belongs to Delta Foods",
    );
    await expect(addAccount(db, lead, { ...input, last4: "5555" })).rejects.toThrow("already here");
  });

  it("lets a person fill in a missing amount, says who did, and can undo it", async () => {
    await send(
      { body: alertA({ ref: "TXN301", amount: "unavailable", at: "02-Jan-2027 09:00" }) },
      {
        body: alertA({ ref: "TXN302", amount: "NGN 100,000.00", at: "02-Jan-2027 10:00", balance: "NGN 7,600,000.00" }),
      },
    );
    const [e] = await held(),
      b = await book(),
      account = b.accounts[0].id;
    const says = (amount: number | null) =>
      evidence(b.entries, account, new Date(e.parts.occurredAt!), { kind: "debit", amount });
    expect(says(null)).toMatchObject({ say: "moved", amount: 30_000_000 });
    expect(says(30_000_000)).toMatchObject({ say: "moved" });
    // The bank did give a balance, but it bears out neither answer.
    expect(says(25_000_000)).toMatchObject({ say: "neither", next: { reference: "TXN302" } });
    const good = {
      accountId: account,
      kind: "debit",
      amount: "300,000",
      occurredAt: "2027-01-02T09:00",
      reference: "TXN301",
      why: "Seen on the bank's website",
    };
    await expect(completeHeld(db, lead, e.id, { ...good, amount: "0" })).rejects.toThrow();
    await expect(completeHeld(db, lead, e.id, { ...good, why: "" })).rejects.toThrow();
    // The email clearly says TXN301 went out, so neither can be changed here.
    await completeHeld(db, lead, e.id, { ...good, kind: "credit", reference: "SOMETHING" });
    expect(await closing()).toBe(7_600_000);
    const [t] = await db.select().from(s.transactions).where(eq(s.transactions.reference, "TXN301"));
    expect(t).toMatchObject({ kind: "debit", enteredBy: lead.userId, enteredWhy: "Seen on the bank's website" });
    await expect(completeHeld(db, lead, e.id, good)).rejects.toThrow("already dealt with");
    await undoSettled(db, lead, e.id);
    expect(await closing()).toBe(7_900_000);
    expect(await held()).toHaveLength(1);
  });

  it("asks whether the money moved when the bank does not say, and takes either answer", async () => {
    await send({
      body: alertA({ ref: "TXN303", amount: "NGN 400,000.00", at: "02-Jan-2027 09:00", status: "PENDING" }),
    });
    const [e] = await held(),
      answer = { accountId: (await book()).accounts[0].id, why: "Checked with the bank" };
    expect(e).toMatchObject({ reason: "status", parts: { amount: 40_000_000 } });
    await expect(completeHeld(db, lead, e.id, answer)).rejects.toThrow("Say whether the money moved.");
    expect(await completeHeld(db, lead, e.id, { ...answer, outcome: "failed" })).toMatchObject({ transactionId: null });
    // No figure moves, and there is an alert for somebody to follow up.
    expect(await closing()).toBe(8_000_000);
    expect((await live()).map((a) => a.rule)).toEqual(["failed-payment"]);
    expect(await held()).toEqual([]);
    await undoSettled(db, lead, e.id);
    expect([(await live()).length, (await held()).length]).toEqual([0, 1]);
    await completeHeld(db, lead, e.id, { ...answer, outcome: "moved" });
    expect(await closing()).toBe(7_600_000);
  });

  it("never counts a payment that the bank says failed because a person filled in what was missing", async () => {
    const body = alertA({ ref: "N/A", amount: "NGN 400,000.00", at: "02-Jan-2027 09:00", status: "FAILED - limit" });
    await send({ body });
    const [e] = await held();
    expect(e).toMatchObject({ reason: "details", why: expect.stringContaining("The bank says that it failed.") });
    await completeHeld(db, lead, e.id, {
      accountId: (await book()).accounts[0].id,
      reference: "BY-HAND-1",
      why: "The bank gave none",
    });
    expect(await closing()).toBe(8_000_000);
    const [f] = await db.select().from(s.failedPayments);
    expect(f).toMatchObject({ reference: "BY-HAND-1", why: "Limit", amount: 40_000_000 });
  });

  it("asks for the date when an email's own is years away, and refuses such a date by hand", async () => {
    await send({
      sent: "2027-01-02T08:02:00Z",
      body: alertA({ ref: "TXN305", amount: "NGN 100,000.00", at: "02-Jan-2072 09:00" }),
    });
    const [e] = await held(),
      fill = {
        accountId: (await book()).accounts[0].id,
        kind: "debit",
        amount: "100,000",
        occurredAt: "2072-01-02T09:00",
        reference: "TXN305",
        why: "The year was a typing mistake",
      };
    expect(e).toMatchObject({ reason: "details", parts: { occurredAt: null, amount: 10_000_000 } });
    await expect(completeHeld(db, lead, e.id, fill)).rejects.toThrow("more than a year from now");
    await completeHeld(db, lead, e.id, { ...fill, occurredAt: "2027-01-02T09:00" });
    expect(await closing()).toBe(7_900_000);
  });

  it("spots when the bank's next balance shows that no money moved", async () => {
    await send(
      { body: alertA({ ref: "TXN301", amount: "unavailable", at: "02-Jan-2027 09:00" }) },
      {
        body: alertA({ ref: "TXN302", amount: "NGN 100,000.00", at: "02-Jan-2027 10:00", balance: "NGN 7,900,000.00" }),
      },
    );
    const b = await book();
    expect(
      evidence(b.entries, b.accounts[0].id, new Date("2027-01-02T08:00:00Z"), { kind: "debit", amount: null }),
    ).toMatchObject({ say: "no-movement" });
    const [e] = await held();
    await dismissHeld(db, lead, e.id, { why: "The next balance matches" });
    expect(await held()).toEqual([]);
    await undoSettled(db, lead, e.id);
    expect(await held()).toHaveLength(1);
  });

  it("lets a person choose between two emails that disagree", async () => {
    const at = "02-Jan-2027 09:00";
    await send(
      { body: alertA({ ref: "TXN101", amount: "NGN 1,000,000.00", at }) },
      { body: alertA({ ref: "TXN101", amount: "NGN 1,200,000.00", at }), sent: "2027-01-03T08:00:00Z" },
    );
    const [e] = await held();
    expect(e.why).toContain("₦1,200,000 instead of ₦1,000,000");
    await replaceWithHeld(db, lead, e.id, { why: "The bank sent a correction" });
    expect(await closing()).toBe(6_800_000);
    expect(await held()).toEqual([]);
  });

  it("says which of two contradicting emails the bank's next balance fits", async () => {
    const at = "02-Jan-2027 09:00",
      next = (balance: string) => ({
        body: alertA({ ref: "TXN102", amount: "NGN 100,000.00", at: "02-Jan-2027 10:00", balance }),
      }),
      fits = async () => {
        const b = await book(),
          t = b.entries.find((x) => x.reference === "TXN101")!;
        return bornOut(b.entries, t.accountId, t, -100_000_000, -120_000_000)?.fits;
      };
    await send({ body: alertA({ ref: "TXN101", amount: "NGN 1,000,000.00", at }) });
    expect(await fits()).toBeUndefined();
    await send(next("NGN 6,900,000.00"));
    expect(await fits()).toBe("record");
    ({ db, lead } = await world());
    await send({ body: alertA({ ref: "TXN101", amount: "NGN 1,000,000.00", at }) }, next("NGN 6,700,000.00"));
    expect(await fits()).toBe("email");
    ({ db, lead } = await world());
    await send({ body: alertA({ ref: "TXN101", amount: "NGN 1,000,000.00", at }) }, next("NGN 5,000,000.00"));
    expect(await fits()).toBeUndefined();
  });

  it("lets a person accept that a recorded payment failed after all, and go back on it", async () => {
    const at = "02-Jan-2027 09:00",
      paid = { body: alertA({ ref: "TXN101", amount: "NGN 6,500,000.00", at }), sent: "2027-01-02T08:01:00Z" },
      failed = {
        body: alertA({ ref: "TXN101", amount: "NGN 6,500,000.00", at, status: "FAILED - reversed" }),
        sent: "2027-01-02T08:30:00Z",
      };
    await send(paid, failed);
    expect(await closing()).toBe(1_500_000);
    const [e] = await held();
    expect(e).toMatchObject({ reason: "conflict", why: expect.stringContaining("already recorded as a payment") });
    expect(await replaceWithHeld(db, lead, e.id, { why: "The bank confirmed it" })).toMatchObject({
      transactionId: null,
    });
    // The money counts no longer, the refusal is an alert, and nothing waits.
    expect(await closing()).toBe(8_000_000);
    expect((await live()).map((a) => a.rule)).toEqual(["failed-payment"]);
    expect(await held()).toEqual([]);
    const now = await snapshot(db, lead);
    await send(paid, failed);
    expect(await snapshot(db, lead)).toEqual(now);
    // The other one is set aside, not lost. Taking it up again and choosing it brings everything back.
    await expect(undoSettled(db, lead, e.id)).rejects.toThrow("Undo the decision on that one");
    const [old] = await db.select().from(s.emails).where(eq(s.emails.result, "dismissed"));
    await undoSettled(db, lead, old.id);
    expect(await held()).toMatchObject([
      { id: old.id, reason: "conflict", why: expect.stringContaining("₦6,500,000 went out") },
    ]);
    await replaceWithHeld(db, lead, old.id, { why: "The bank was wrong" });
    expect(await closing()).toBe(1_500_000);
    expect(await live("failed-payment")).toEqual([]);
    expect((await live()).map((a) => a.rule).sort()).toEqual(["large-payment", "low-balance"]);
  });

  it("keeps a failed payment and its later retry apart, whichever email comes first", async () => {
    const failed = {
        body: alertA({ ref: "TXN101", amount: "NGN 700,000.00", at: "02-Jan-2027 09:00", status: "FAILED" }),
      },
      paid = { body: alertA({ ref: "TXN101", amount: "NGN 700,000.00", at: "02-Jan-2027 11:00" }) },
      results: unknown[] = [];
    for (const order of [
      [failed, paid],
      [paid, failed],
    ]) {
      ({ db, lead } = await world());
      for (const mail of order) await send(mail);
      expect(await held()).toEqual([]);
      expect(await closing()).toBe(7_300_000);
      results.push((await live()).map((a) => a.rule));
    }
    expect(results).toEqual([["failed-payment"], ["failed-payment"]]);
    // At the same moment, though, the two cannot both be true.
    ({ db, lead } = await world());
    await send(failed);
    await send({ body: alertA({ ref: "TXN101", amount: "NGN 700,000.00", at: "02-Jan-2027 09:00" }) });
    expect(await held()).toMatchObject([{ reason: "conflict" }]);
    expect(await closing()).toBe(8_000_000);
  });
});

describe("alerts", () => {
  const dip = () => send({ body: alertA({ ref: "TXN101", amount: "NGN 6,500,000.00", at: "22-Dec-2026 09:00" }) });

  it("follow the company's own limits", async () => {
    await dip();
    const b = await book();
    expect((await live()).map((a) => a.rule).sort()).toEqual(["large-payment", "low-balance"]);
    await setLimits(db, lead, b.id, { ...b.limits, floor: 100_000_000, large: 700_000_000 });
    expect(await live()).toEqual([]);
    await setLimits(db, lead, b.id, { ...b.limits });
    expect(await live()).toHaveLength(2);
    await expect(setLimits(db, analyst, b.id, b.limits)).rejects.toThrow("Only a monitoring lead");
  });

  it("are strict: exactly on the limit raises nothing", async () => {
    await send({ body: alertA({ ref: "TXN101", amount: "NGN 5,000,000.00", at: "22-Dec-2026 09:00" }) });
    await send({ body: alertA({ ref: "TXN102", amount: "NGN 1,000,000.00", at: "22-Dec-2026 10:00" }) });
    expect(await live()).toEqual([]);
  });

  it("keep notes and stay resolved, until things get worse", async () => {
    await dip();
    const [a] = await live("low-balance");
    await expect(moveAlerts(db, analyst, [a.id], { status: "resolved", note: "" })).rejects.toThrow(
      "Say what was found",
    );
    await moveAlerts(db, analyst, [a.id], { status: "resolved", note: "Waiting for a customer payment" });
    await addNote(db, analyst, { alertId: a.id }, { body: "Call them on Monday", kind: "action", dueOn: "2026-12-28" });
    await send({ body: alertA({ ref: "TXN050", amount: "NGN 10,000.00", at: "21-Dec-2026 09:00", kind: "CREDIT" }) });
    expect((await alertFor(db, lead, a.id)).status).toBe("resolved");
    await send({ body: alertA({ ref: "TXN102", amount: "NGN 1,000,000.00", at: "22-Dec-2026 10:00" }) });
    expect((await alertFor(db, lead, a.id)).status).toBe("open");
    const notes = await db.select().from(s.notes).where(eq(s.notes.alertId, a.id));
    expect(notes.map((n) => n.kind).sort()).toEqual(["action", "status", "system"]);
    const action = notes.find((n) => n.kind === "action")!;
    expect(await toggleAction(db, analyst, action.id)).toBe(true);
    expect(await toggleAction(db, analyst, action.id)).toBe(false);
  });
});

describe("who sees what", () => {
  it("shows an analyst only their company", async () => {
    await send(
      { body: alertA({ ref: "TXN101", amount: "NGN 6,500,000.00", at: "22-Dec-2026 09:00" }) },
      { from: BANK_B, body: alertB({ ref: "HB101", amount: "₦11,000,000.00", at: "22/12/2026 09:00 AM" }) },
    );
    expect((await booksFor(db, analyst)).map((b) => b.name)).toEqual(["Alpha Commodities"]);
    const horizon = await book("Horizon");
    expect(await booksFor(db, analyst, horizon.id)).toEqual([]);
    const theirs = (await db.select().from(s.alerts).where(eq(s.alerts.companyId, horizon.id)))[0];
    await expect(alertFor(db, analyst, theirs.id)).rejects.toThrow("do not have access");
    await expect(moveAlerts(db, analyst, [theirs.id], { status: "looking", note: "" })).rejects.toThrow(
      "do not have access",
    );
    await expect(addNote(db, analyst, { alertId: theirs.id }, { body: "hello" })).rejects.toThrow("do not have access");
    await expect(addNote(db, analyst, { companyId: horizon.id }, { body: "hello" })).rejects.toThrow(
      "do not have access",
    );
    await expect(importFile(db, analyst, "x", mailbox({ body: "x" }))).rejects.toThrow("Only a monitoring lead");
  });

  it("keeps two institutions apart, even with the same accounts and emails", async () => {
    const mail = mailbox({ body: alertA({ ref: "TXN101", amount: "NGN 6,500,000.00", at: "22-Dec-2026 09:00" }) });
    await importFile(db, lead, "a", mail);
    expect((await booksFor(db, other)).every((b) => b.entries.length === 0)).toBe(true);
    expect((await importFile(db, other, "a", mail)).counts.posted).toBe(1);
    const mine = await book();
    expect(await booksFor(db, other, mine.id)).toEqual([]);
    await expect(setLimits(db, other, mine.id, limitsSchema.parse({}))).rejects.toThrow("do not have access");
  });
});
