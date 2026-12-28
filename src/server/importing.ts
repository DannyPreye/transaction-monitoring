import { createHash, randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { bankName } from "@/lib/banks";
import { readAlert, turnOf, type HoldReason, type Reading, type Whole } from "@/lib/banks/read";
import { addressOf, domainOf, isFrom, openFile, readable, type Email, type MailFile } from "@/lib/mail";
import { count, naira } from "@/lib/money";
import { pack } from "@/lib/stored";
import { dayOf, dayText, moment, startOf, timeless } from "@/lib/time";
import { assertLead, type Viewer } from "./access";
import { refreshAlerts } from "./alerts";
import { banksFor } from "./banks";
import { chunks, lock, record, together, type Actor } from "./store";

/** The same email always gives the same fingerprint, whichever kind of file it came in. */
export function fingerprint(e: Email) {
  if (e.row !== undefined)
    return createHash("sha256")
      .update(JSON.stringify(["row", e.messageId ?? "", readable(e).replace(/[^\S\n]+/g, " ")]))
      .digest("hex");
  const parts = [
    (e.messageId ?? "").replace(/[<>\s]/g, "").toLowerCase(),
    addressOf(e.from),
    e.sentAt?.toISOString() ?? "",
    e.subject.replace(/\s+/g, " ").trim(),
    readable(e).replace(/\s+/g, " "),
  ];
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export type Counts = Record<(typeof s.lineResult.enumValues)[number], number>;
export const noCounts = (): Counts => ({ posted: 0, copy: 0, repeat: 0, held: 0, failed: 0, notice: 0, unreadable: 0 });

type AccountRow = typeof s.accounts.$inferSelect;
type Recorded = {
  id: string;
  accountId: string;
  reference: string;
  kind: "credit" | "debit";
  amount: number;
  occurredAt: Date;
  reported: number | null;
  /** The main email was forwarded by a colleague, so the bank's own copy should replace it. */ secondHand: boolean;
};
export type Outcome =
  | { result: "notice"; why: string }
  | { result: "held"; reason: HoldReason; why: string }
  | { result: "copy"; of: Recorded | null; why: string }
  | { result: "posted" | "failed"; account: AccountRow; parts: Whole; why: string | null };

const key = (accountId: string, reference: string) => `${accountId}|${reference}`;
const minute = (d: Date) => Math.floor(d.getTime() / 60_000);
/** One of the two may only give the day, as bank statements do. */
const sameTime = (a: Date, b: Date) =>
  minute(a) === minute(b) || ((timeless(a) || timeless(b)) && dayOf(a) === dayOf(b));

/** Where two emails about the same reference disagree, in words. */
export function differences(
  had: Pick<Recorded, "kind" | "amount" | "occurredAt" | "reported">,
  now: { kind: string; amount: number; occurredAt: Date; balance: number | null },
) {
  const out: string[] = [];
  if (had.kind !== now.kind)
    out.push(`money ${now.kind === "credit" ? "in" : "out"} instead of ${had.kind === "credit" ? "in" : "out"}`);
  if (had.amount !== now.amount) out.push(`${naira(now.amount)} instead of ${naira(had.amount)}`);
  if (!sameTime(had.occurredAt, now.occurredAt))
    out.push(`${moment(now.occurredAt)} instead of ${moment(had.occurredAt)}`);
  if (had.reported !== null && now.balance !== null && had.reported !== now.balance)
    out.push(`a balance of ${naira(now.balance)} instead of ${naira(had.reported)}`);
  return out;
}

/** What is already on record, kept up to date while a file is worked through. */
export class Records {
  private posted = new Map<string, Recorded>();
  private failed = new Map<string, Recorded>();
  constructor(
    private accounts: AccountRow[],
    private domain: string,
  ) {}
  account = (bank: string | null, last4: string | null) =>
    this.accounts.find((a) => a.bank === bank && a.last4 === last4);
  add = (what: "posted" | "failed", r: Recorded) => this[what].set(key(r.accountId, r.reference), r);

  /** Decides what one email is. The order of these checks matters: a harmless copy is never held. */
  decide(r: Reading): Outcome {
    if (r.result === "notice") return { result: "notice", why: r.why };
    if (r.result === "held") return { result: "held", reason: r.reason, why: r.why };
    const parts = r.parts as Whole,
      account = this.account(parts.bank, parts.last4);
    if (!account)
      return {
        result: "held",
        reason: "account",
        why: `No company here has an account ending ${parts.last4} at ${bankName(parts.bank)}.`,
      };
    const had = this.posted.get(key(account.id, parts.reference)),
      refused = this.failed.get(key(account.id, parts.reference)),
      outside = r.forwardedBy && !isFrom(r.forwardedBy, this.domain) ? r.forwardedBy : null,
      doubt =
        r.unproven &&
        `The mail server that took it in could not confirm that ${domainOf(r.forwardedBy ?? r.sender)} sent it, so it may be a fake.`,
      conflict = (why: string): Outcome => ({
        result: "held",
        reason: "conflict",
        why: `${why}${outside ? ` It was forwarded by ${outside}, who is outside your organisation.` : ""}${doubt ? ` ${doubt}` : ""}`,
      });
    // A payment that failed and went through later is no contradiction: both happened. Any other mix of the two is.
    if (had && r.result === "failed" && minute(parts.occurredAt) >= minute(had.occurredAt))
      return conflict(
        `The bank says ${parts.reference} failed, but it is already recorded as a payment of ${naira(had.amount)}.`,
      );
    if (!had && refused && r.result === "alert" && minute(parts.occurredAt) <= minute(refused.occurredAt))
      return conflict(
        `The bank said ${parts.reference} failed, but this one says ${naira(parts.amount)} ${parts.kind === "credit" ? "came in" : "went out"}.`,
      );
    const before = r.result === "failed" ? refused : had;
    if (before) {
      const differ = differences(before, parts);
      if (!differ.length && parts.made && parts.place !== undefined && parts.balance === null)
        return {
          result: "held",
          reason: "details",
          why: "Another payment here is the same in every way, and neither has a reference or a balance. If this is a second payment, give it a reference of its own.",
        };
      return differ.length
        ? conflict(`${parts.reference} is already recorded, but this one says ${differ.join(", and ")}.`)
        : {
            result: "copy",
            of: before,
            why: parts.made
              ? "This payment was recorded already. It was counted once."
              : `Another notification about ${parts.reference}. It was counted once.`,
          };
    }
    if (parts.occurredAt < startOf(account.openedOn))
      return {
        result: "held",
        reason: "early",
        why: `It is dated ${moment(parts.occurredAt)}. The opening balance is for ${dayText(account.openedOn)}, so it already includes this.`,
      };
    if (outside)
      return {
        result: "held",
        reason: "sender",
        why: `It was forwarded by ${outside}, who is outside your organisation, so nobody has confirmed it is real.`,
      };
    if (doubt) return { result: "held", reason: "sender", why: doubt };
    return {
      result: r.result === "failed" ? "failed" : "posted",
      account,
      parts,
      why: r.result === "failed" ? r.why : null,
    };
  }
}

/** Loads whatever is already on record for a set of readings. */
export async function recordsFor(tx: Db, institutionId: string, domain: string, readings: Reading[]) {
  const accounts = await tx.select().from(s.accounts).where(eq(s.accounts.institutionId, institutionId)),
    records = new Records(accounts, domain),
    references = [...new Set(readings.map((r) => r.parts.reference).filter((x): x is string => !!x))];
  for (const some of chunks(references)) {
    const rows = await tx
      .select({
        id: s.transactions.id,
        accountId: s.transactions.accountId,
        reference: s.transactions.reference,
        kind: s.transactions.kind,
        amount: s.transactions.amount,
        occurredAt: s.transactions.occurredAt,
        reported: s.transactions.reported,
        secondHand: sql<boolean>`${s.emails.forwardedBy} is not null`,
      })
      .from(s.transactions)
      .innerJoin(s.emails, eq(s.emails.id, s.transactions.emailId))
      .where(and(eq(s.transactions.institutionId, institutionId), inArray(s.transactions.reference, some)));
    rows.forEach((r) => records.add("posted", r));
    const refused = await tx
      .select({
        id: s.failedPayments.id,
        accountId: s.failedPayments.accountId,
        reference: s.failedPayments.reference,
        kind: s.failedPayments.kind,
        amount: s.failedPayments.amount,
        occurredAt: s.failedPayments.occurredAt,
      })
      .from(s.failedPayments)
      .where(and(eq(s.failedPayments.institutionId, institutionId), inArray(s.failedPayments.reference, some)));
    refused.forEach((r) => records.add("failed", { ...r, reported: null, secondHand: false }));
  }
  return records;
}

type NewTransaction = typeof s.transactions.$inferInsert & { id: string };
type NewEmail = typeof s.emails.$inferInsert & { id: string };
export const asTransaction = (a: AccountRow, p: Whole, emailId: string): NewTransaction => ({
  id: randomUUID(),
  institutionId: a.institutionId,
  companyId: a.companyId,
  accountId: a.id,
  kind: p.kind,
  amount: p.amount,
  occurredAt: p.occurredAt,
  reference: p.reference,
  refOrder: turnOf(p),
  about: p.about,
  party: p.party,
  reported: p.balance,
  emailId,
});
export const asFailed = (a: AccountRow, p: Whole, emailId: string, why: string) => ({
  id: randomUUID(),
  institutionId: a.institutionId,
  companyId: a.companyId,
  accountId: a.id,
  kind: p.kind,
  amount: p.amount,
  occurredAt: p.occurredAt,
  reference: p.reference,
  about: p.about,
  party: p.party,
  why,
  emailId,
});

/** One email that has been read and still has to be placed. */
export type Item = { id: string; print: string; sentAt: Date | null; reading: Reading };

/**
 * Decides what each email is, one after the other: the bank's own before forwarded ones, then in the order they were
 * sent, never in the order they appear in a file. That, and the rule that one bank reference on one account is one
 * transaction, is why the result is the same whatever the order and however many times a file is imported.
 */
export async function place(tx: Db, house: { id: string; domain: string }, items: Item[]) {
  const inTurn = [...items].sort(
      (a, b) =>
        Number(!!a.reading.forwardedBy) - Number(!!b.reading.forwardedBy) ||
        (a.sentAt?.getTime() ?? Infinity) - (b.sentAt?.getTime() ?? Infinity) ||
        (a.print < b.print ? -1 : 1),
    ),
    records = await recordsFor(
      tx,
      house.id,
      house.domain,
      inTurn.map((x) => x.reading),
    ),
    transactions = new Map<string, NewTransaction>(),
    failed: ReturnType<typeof asFailed>[] = [],
    better: { id: string; emailId?: string; reported?: number }[] = [],
    /** The companies whose figures change. */ companies = new Set<string>(),
    placed: { id: string; reading: Reading; outcome: Outcome; transactionId: string | null }[] = [];
  for (const { id, reading } of inTurn) {
    const o = records.decide(reading);
    let transactionId: string | null = null;
    if (o.result === "posted") {
      const t = asTransaction(o.account, o.parts, id);
      transactions.set(t.id, t);
      records.add("posted", { ...t, reported: o.parts.balance, secondHand: !!reading.forwardedBy });
      companies.add(o.account.companyId);
      transactionId = t.id;
    } else if (o.result === "failed") {
      const f = asFailed(o.account, o.parts, id, o.why!);
      failed.push(f);
      records.add("failed", { ...f, reported: null, secondHand: false });
      companies.add(o.account.companyId);
    } else if (o.result === "copy" && reading.result === "alert" && o.of) {
      transactionId = o.of.id;
      // The bank's own email is the better source, and a copy may carry a balance the first one lacked.
      const swap = o.of.secondHand && !reading.forwardedBy,
        balance = o.of.reported === null ? reading.parts.balance : null;
      if (swap || balance !== null) {
        const mine = transactions.get(o.of.id),
          set = { ...(swap ? { emailId: id } : {}), ...(balance !== null ? { reported: balance } : {}) };
        if (mine) Object.assign(mine, set);
        else better.push({ id: o.of.id, ...set });
        if (swap) o.of.secondHand = false;
        if (balance !== null) o.of.reported = balance;
      }
    }
    placed.push({ id, reading, outcome: o, transactionId });
  }
  return {
    placed,
    companies,
    /** Saves what was decided. The emails themselves have to be saved first. */
    async save() {
      for (const some of chunks([...transactions.values()])) await tx.insert(s.transactions).values(some);
      for (const some of chunks(failed)) await tx.insert(s.failedPayments).values(some);
      for (const { id, ...set } of better) {
        const [t] = await tx
          .update(s.transactions)
          .set(set)
          .where(eq(s.transactions.id, id))
          .returning({ c: s.transactions.companyId });
        companies.add(t.c);
      }
    },
  };
}

/**
 * Whether the next thing to do with what was just imported is to say whose accounts it is about. The same file again is
 * simply nothing new, even if a few of its emails still wait for that, unless none of it was ever recorded.
 */
export async function needsAccounts(db: Db, v: Viewer, importIds: string[]) {
  if (!importIds.length) return false;
  const lines = await db
      .selectDistinct({ came: s.importLines.result, now: s.emails.result, reason: s.emails.reason })
      .from(s.importLines)
      .innerJoin(s.emails, eq(s.emails.id, s.importLines.emailId))
      .where(and(eq(s.emails.institutionId, v.institutionId), inArray(s.importLines.importId, importIds))),
    waits = lines.filter((l) => l.now === "held" && (l.reason === "account" || l.reason === "sender"));
  return (
    waits.some((l) => l.came !== "repeat") ||
    (waits.length > 0 && !lines.some((l) => l.now === "posted" || l.now === "copy" || l.now === "failed"))
  );
}

/** Imports one file. */
export const importFile = async (db: Db, v: Viewer, fileName: string, bytes: Uint8Array) =>
  importMail(db, v, { name: fileName, size: bytes.length, file: await openFile(bytes) });

type Mail = { name: string; size: number; file: MailFile };
/** Imports the emails from one file that has been opened. Everything is saved in one step, or nothing is. */
export async function importMail(db: Db, v: Viewer, mail: Mail) {
  assertLead(v);
  const { importId, counts, total } = await takeIn(db, v, mail);
  return { importId: importId!, counts, total };
}

/**
 * The work behind every import. A mailbox is read in parts, by nobody in particular, so for that there are two more
 * things: `into` adds to an import that has begun, and `also` is saved in the same step. A part of a mailbox with
 * nothing new in it leaves no import behind.
 */
export async function takeIn(
  db: Db,
  who: Actor,
  { name, size, file }: Mail,
  part?: { into: string | null; also: (tx: Db) => Promise<void> },
) {
  const opened = file.emails.map((e) => ({ ...e, print: fingerprint(e) }));

  return together(db, async (tx) => {
    const house = await lock(tx, who.institutionId),
      banks = await banksFor(tx, who.institutionId),
      counts = noCounts(),
      lines: Omit<typeof s.importLines.$inferInsert, "importId">[] = [],
      line = (position: number, result: keyof Counts, emailId: string | null, why: string | null) => {
        counts[result]++;
        lines.push({ position, result, emailId, why });
      };
    await part?.also(tx);

    // 1. Emails we have seen before, in this file or an earlier one.
    const seen = new Map<string, string>();
    for (const some of chunks([...new Set(opened.map((e) => e.print))]))
      for (const e of await tx
        .select({ id: s.emails.id, print: s.emails.fingerprint })
        .from(s.emails)
        .where(and(eq(s.emails.institutionId, who.institutionId), inArray(s.emails.fingerprint, some))))
        seen.set(e.print, e.id);
    const fresh = new Map<string, (typeof opened)[number]>();
    for (const email of opened) {
      const had = seen.get(email.print);
      if (had)
        line(
          email.position,
          "repeat",
          had,
          email.row === undefined
            ? "Exactly the same email was already here."
            : "Exactly the same entry was already here.",
        );
      else {
        const id = randomUUID();
        seen.set(email.print, id);
        fresh.set(id, email);
      }
    }
    file.broken.forEach((b) => line(b.position, "unreadable", null, b.why));
    if (part && !fresh.size && !file.broken.length)
      return { importId: part.into, counts, total: lines.length, saved: 0 };

    // 2. Decide what each new email is.
    const work = await place(
      tx,
      house,
      [...fresh].map(([id, e]) => ({ id, print: e.print, sentAt: e.sentAt, reading: readAlert(e, banks) })),
    );
    const [{ importId }] = part?.into
      ? await tx
          .update(s.imports)
          .set({ bytes: sql`least(${s.imports.bytes}::bigint + ${size}, 2147483647)` })
          .where(eq(s.imports.id, part.into))
          .returning({ importId: s.imports.id })
      : await tx
          .insert(s.imports)
          .values({
            institutionId: who.institutionId,
            fileName: name.replace(/[\u0000-\u001f]/g, "").slice(0, 200) || "emails",
            format: file.format,
            bytes: size,
            importedBy: who.userId,
          })
          .returning({ importId: s.imports.id });
    const newEmails = work.placed.map(({ id, reading, outcome: o, transactionId }): NewEmail => {
      const email = fresh.get(id)!;
      line(email.position, o.result, id, o.why);
      return {
        id,
        institutionId: who.institutionId,
        importId,
        fingerprint: email.print,
        messageId: email.messageId,
        sender: email.from.slice(0, 500),
        recipient: email.to?.slice(0, 500) ?? null,
        subject: email.subject.slice(0, 1000),
        sentAt: email.sentAt,
        html: email.html,
        body: email.body,
        row: email.row ?? null,
        forwardedBy: reading.forwardedBy,
        unproven: !!email.unproven,
        result: o.result,
        reason: o.result === "held" ? o.reason : null,
        why: o.why,
        parts: pack(reading.parts),
        transactionId,
      };
    });

    // 3. Save it all.
    for (const some of chunks(newEmails, 250)) await tx.insert(s.emails).values(some);
    await work.save();
    for (const some of chunks(lines, 1000))
      await tx.insert(s.importLines).values(some.map((l) => ({ ...l, importId })));
    await refreshAlerts(tx, [...work.companies]);
    if (!part) await record(tx, who, "import", `Imported ${name}: ${summed(counts)}`);
    return { importId, counts, total: lines.length, saved: lines.length };
  });
}
/** "5 new transactions, 2 copies, 1 held", for the log. */
export const summed = (c: Counts) =>
  `${count(c.posted, "new transaction")}, ${count(c.copy + c.repeat, "copy", "copies")}, ${c.held} held`;

/** What became of the emails in one import, in the order of the file. */
export const linesIn = (db: Db, v: Viewer, importId: string) =>
  db
    .select({
      result: s.importLines.result,
      emailId: s.importLines.emailId,
      reason: s.emails.reason,
      transactionId: s.emails.transactionId,
    })
    .from(s.importLines)
    .innerJoin(s.imports, eq(s.imports.id, s.importLines.importId))
    .leftJoin(s.emails, eq(s.emails.id, s.importLines.emailId))
    .where(and(eq(s.importLines.importId, importId), eq(s.imports.institutionId, v.institutionId)))
    .orderBy(s.importLines.position);
