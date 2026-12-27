import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { BANKS, bankName } from "@/lib/banks";
import { dateProblem, partyIn, type Parts, type Whole } from "@/lib/banks/read";
import type { Entry } from "@/lib/ledger";
import { limitsSchema } from "@/lib/limits";
import { count, naira, parseAmount, type Kobo } from "@/lib/money";
import { readStored, unpack } from "@/lib/stored";
import { dayText, parseBankTime, startOf } from "@/lib/time";
import { assertLead, companyFor, isId, NotFound, Refused, type Viewer } from "./access";
import { refreshAlerts } from "./alerts";
import { asFailed, asTransaction, differences, recordsFor } from "./importing";
import { lock, record, together } from "./store";

type EmailRow = typeof s.emails.$inferSelect;

/** One held email. Only leads settle them, because a held email may belong to any company. */
async function heldEmail(tx: Db, v: Viewer, id: unknown): Promise<EmailRow> {
  assertLead(v);
  if (!isId(id)) throw new NotFound("That email");
  const [e] = await tx
    .select()
    .from(s.emails)
    .where(and(eq(s.emails.id, id), eq(s.emails.institutionId, v.institutionId)));
  if (!e) throw new NotFound("That email");
  if (e.result !== "held") throw new Refused("Someone has already dealt with this email.");
  return e;
}

/** An amount typed by a person, in naira. */
export const nairaInput = (what: string) =>
  z
    .string(`Enter ${what}.`)
    .trim()
    .min(1, `Enter ${what}.`)
    .transform((said, ctx) => {
      const a = parseAmount(said);
      if (a.ok) return a.kobo;
      ctx.addIssue({
        code: "custom",
        message:
          a.why === "not-positive"
            ? "Enter an amount above zero."
            : a.why === "too-large"
              ? "Enter an amount below ₦1 trillion."
              : "Enter an amount in naira, such as 450,000.",
      });
      return z.NEVER;
    });
const openingInput = z
  .string("Enter the opening balance.")
  .trim()
  .transform((said, ctx) => {
    const a = parseAmount(said === "0" ? "0.00" : said);
    if (a.ok || /^(?:₦|NGN)?\s*0+(?:\.0{1,2})?$/i.test(said)) return a.ok ? a.kobo : 0;
    ctx.addIssue({ code: "custom", message: "Enter an amount in naira, such as 8,000,000." });
    return z.NEVER;
  });
const reason = z
  .string("Say how you know.")
  .trim()
  .min(3, "Say how you know. It is kept with the record.")
  .max(1000, "Use 1,000 characters or fewer.");
const dateAndTime = z.string("Choose the date and time.").transform((said, ctx) => {
  const d = parseBankTime(said);
  if (d) return d;
  ctx.addIssue({ code: "custom", message: "Choose the date and time." });
  return z.NEVER;
});

export const accountInput = z
  .object({
    /** An existing company, or "new". */ companyId: z.string("Choose a company."),
    companyName: z.string().trim().max(120, "Use 120 characters or fewer.").optional(),
    bank: z.string("Choose a bank.").refine((b) => BANKS.some((x) => x.id === b), "Choose a bank."),
    last4: z
      .string("Enter four digits.")
      .trim()
      .regex(/^\d{4}$/, "Enter the last four digits."),
    opening: openingInput,
    openedOn: z.iso.date("Choose a date."),
    floor: nairaInput("the minimum balance").optional(),
    large: nairaInput("the limit for one payment").optional(),
  })
  .superRefine((x, ctx) => {
    if (x.companyId !== "new") {
      if (!isId(x.companyId)) ctx.addIssue({ code: "custom", path: ["companyId"], message: "Choose a company." });
      return;
    }
    if (!x.companyName) ctx.addIssue({ code: "custom", path: ["companyName"], message: "Enter the company's name." });
    if (x.floor === undefined) ctx.addIssue({ code: "custom", path: ["floor"], message: "Enter the minimum balance." });
    if (x.large === undefined)
      ctx.addIssue({ code: "custom", path: ["large"], message: "Enter the limit for one payment." });
  });

/** Adds a bank account, with a new company if needed, then reads the emails that were waiting for it again. */
export async function addAccount(db: Db, v: Viewer, raw: unknown) {
  assertLead(v);
  const x = accountInput.parse(raw);
  return together(db, async (tx) => {
    const house = await lock(tx, v.institutionId);
    let company: { id: string; name: string };
    if (x.companyId === "new") {
      const [same] = await tx
        .select({ id: s.companies.id })
        .from(s.companies)
        .where(
          and(
            eq(s.companies.institutionId, v.institutionId),
            eq(sql`lower(${s.companies.name})`, x.companyName!.toLowerCase()),
          ),
        );
      if (same) throw new Refused(`${x.companyName} is already here. Choose it from the list instead.`);
      [company] = await tx
        .insert(s.companies)
        .values({
          institutionId: v.institutionId,
          name: x.companyName!,
          limits: limitsSchema.parse({ floor: x.floor, large: x.large }),
        })
        .returning({ id: s.companies.id, name: s.companies.name });
    } else company = await companyFor(tx, v, x.companyId);
    const [taken] = await tx
      .select({ name: s.companies.name })
      .from(s.accounts)
      .innerJoin(s.companies, eq(s.companies.id, s.accounts.companyId))
      .where(
        and(eq(s.accounts.institutionId, v.institutionId), eq(s.accounts.bank, x.bank), eq(s.accounts.last4, x.last4)),
      );
    if (taken) throw new Refused(`The ${bankName(x.bank)} account ending ${x.last4} already belongs to ${taken.name}.`);
    await tx.insert(s.accounts).values({
      institutionId: v.institutionId,
      companyId: company.id,
      bank: x.bank,
      last4: x.last4,
      opening: x.opening,
      openedOn: x.openedOn,
    });
    const read = await readAgain(tx, v, house.domain, x.bank, x.last4);
    await refreshAlerts(tx, [company.id]);
    await record(
      tx,
      v,
      "account",
      `Added ${company.name}'s ${bankName(x.bank)} account ending ${x.last4}, opening at ${naira(x.opening)}${read ? `. ${count(read, "held email")} read again` : ""}`,
      company.id,
    );
    return { companyId: company.id, company: company.name, read };
  });
}

/** Reads the emails that were held for an unknown account again, now that it is known. */
async function readAgain(tx: Db, v: Viewer, domain: string, bank: string, last4: string) {
  const waiting = await tx
    .select()
    .from(s.emails)
    .where(
      and(
        eq(s.emails.institutionId, v.institutionId),
        eq(s.emails.result, "held"),
        eq(s.emails.reason, "account"),
        eq(sql`${s.emails.parts}->>'bank'`, bank),
        eq(sql`${s.emails.parts}->>'last4'`, last4),
      ),
    );
  if (!waiting.length) return 0;
  const again = waiting
      .map((e) => ({ e, reading: readStored(e) }))
      .sort(
        (a, b) =>
          Number(!!a.reading.forwardedBy) - Number(!!b.reading.forwardedBy) ||
          (a.e.sentAt?.getTime() ?? Infinity) - (b.e.sentAt?.getTime() ?? Infinity) ||
          (a.e.fingerprint < b.e.fingerprint ? -1 : 1),
      ),
    records = await recordsFor(
      tx,
      v.institutionId,
      domain,
      again.map((x) => x.reading),
    );
  let done = 0;
  for (const { e, reading } of again) {
    const o = records.decide(reading);
    let transactionId: string | null = null;
    if (o.result === "posted") {
      const t = asTransaction(o.account, o.parts, e.id);
      await tx.insert(s.transactions).values(t);
      records.add("posted", { ...t, reported: o.parts.balance, secondHand: !!reading.forwardedBy });
      transactionId = t.id;
    } else if (o.result === "failed") {
      const f = asFailed(o.account, o.parts, e.id, o.why!);
      await tx.insert(s.failedPayments).values(f);
      records.add("failed", { ...f, reported: null, secondHand: false });
    } else if (o.result === "copy") transactionId = reading.result === "alert" ? (o.of?.id ?? null) : null;
    if (o.result !== "held") done++;
    await tx
      .update(s.emails)
      .set({ result: o.result, reason: o.result === "held" ? o.reason : null, why: o.why, transactionId })
      .where(eq(s.emails.id, e.id));
  }
  return done;
}

export const completeInput = z.object({
  accountId: z.string("Choose the account.").refine(isId, "Choose the account."),
  kind: z.enum(["credit", "debit"], "Choose which way the money went."),
  amount: nairaInput("the amount"),
  occurredAt: dateAndTime,
  reference: z
    .string("Enter the bank's reference.")
    .trim()
    .transform((r) => r.replace(/\s+/g, "").toUpperCase())
    .refine((r) => /^[A-Z0-9][A-Z0-9/._-]{1,63}$/.test(r), "Enter the bank's reference."),
  about: z.string().trim().max(300, "Use 300 characters or fewer.").optional(),
  why: reason,
});
/**
 * Records a held email as a transaction, with the missing parts filled in by a person. Whatever the email did say
 * clearly is kept, so only the gaps can be filled. Who did it and why stays with the transaction.
 */
export async function completeHeld(db: Db, v: Viewer, id: unknown, raw: unknown) {
  return together(db, async (tx) => {
    const house = await lock(tx, v.institutionId),
      e = await heldEmail(tx, v, id),
      said = unpack(e.parts);
    if (e.reason === "conflict" || e.reason === "early" || e.reason === "account")
      throw new Refused("This email cannot be filled in. Use one of the other choices.");
    const x = completeInput.parse({
      ...(raw as object),
      ...(said.kind && e.reason !== "details" ? { kind: said.kind } : {}),
      ...(said.amount && e.reason !== "amount" ? { amount: naira(said.amount) } : {}),
      ...(said.reference ? { reference: said.reference } : {}),
    });
    const [a] = await tx
      .select()
      .from(s.accounts)
      .where(and(eq(s.accounts.id, x.accountId), eq(s.accounts.institutionId, v.institutionId)));
    if (!a) throw new NotFound("That account");
    if (said.last4 && said.bank && (a.last4 !== said.last4 || a.bank !== said.bank))
      throw new Refused(
        `This email is about the ${bankName(said.bank)} account ending ${said.last4}. Choose that one.`,
      );
    if (x.occurredAt < startOf(a.openedOn))
      throw new z.ZodError([
        {
          code: "custom",
          path: ["occurredAt"],
          message: `This account's opening balance is for ${dayText(a.openedOn)}, so choose a later date.`,
          input: x.occurredAt,
        },
      ]);
    // A person may know better than the email's own date, but not that a payment is years away.
    const late = dateProblem(x.occurredAt, null);
    if (late) throw new z.ZodError([{ code: "custom", path: ["occurredAt"], message: late, input: x.occurredAt }]);
    const about = x.about || said.about,
      parts: Whole = {
        bank: a.bank,
        last4: a.last4,
        kind: x.kind,
        amount: x.amount,
        occurredAt: said.occurredAt ?? x.occurredAt,
        reference: x.reference,
        about,
        party: partyIn(about),
        balance: said.balance,
      };
    const records = await recordsFor(tx, v.institutionId, house.domain, [
        { result: "alert", forwardedBy: null, parts } as Parameters<typeof recordsFor>[3][number],
      ]),
      o = records.decide({ result: "alert", forwardedBy: null, parts });
    if (o.result === "copy")
      throw new z.ZodError([
        { code: "custom", path: ["reference"], message: `${x.reference} is already recorded.`, input: x.reference },
      ]);
    if (o.result === "held")
      throw new z.ZodError([{ code: "custom", path: ["reference"], message: o.why, input: x.reference }]);
    const t = { ...asTransaction(a, parts, e.id), enteredBy: v.userId, enteredWhy: x.why };
    await tx.insert(s.transactions).values(t);
    await tx
      .update(s.emails)
      .set({ result: "posted", transactionId: t.id, settledBy: v.userId, settledAt: new Date(), settledWhy: x.why })
      .where(eq(s.emails.id, e.id));
    await refreshAlerts(tx, [a.companyId]);
    await record(
      tx,
      v,
      "held",
      `Filled in ${x.reference}: ${naira(x.amount)} ${x.kind === "credit" ? "in" : "out"}. ${x.why}`,
      a.companyId,
    );
    return { transactionId: t.id, companyId: a.companyId };
  });
}

/** Marks a held email as not a transaction to record. */
export async function dismissHeld(db: Db, v: Viewer, id: unknown, raw: unknown) {
  const { why } = z.object({ why: reason }).parse(raw);
  return together(db, async (tx) => {
    await lock(tx, v.institutionId);
    const e = await heldEmail(tx, v, id);
    await tx
      .update(s.emails)
      .set({ result: "dismissed", settledBy: v.userId, settledAt: new Date(), settledWhy: why })
      .where(eq(s.emails.id, e.id));
    await record(tx, v, "held", `Set aside “${e.subject}”. ${why}`);
  });
}

/**
 * For two emails that contradict each other about one reference: records what this one says in place of the other.
 * That goes for the amount, the date, and whether the payment went through at all. The other email is set aside, not
 * lost: undoing that puts it back in line, and it can be chosen again.
 */
export async function replaceWithHeld(db: Db, v: Viewer, id: unknown, raw: unknown) {
  const { why } = z.object({ why: reason }).parse(raw);
  return together(db, async (tx) => {
    const house = await lock(tx, v.institutionId),
      e = await heldEmail(tx, v, id),
      reading = readStored(e);
    if (e.reason !== "conflict" || (reading.result !== "alert" && reading.result !== "failed"))
      throw new Refused("This email cannot replace a record.");
    const p = reading.parts as Whole,
      account = (await recordsFor(tx, v.institutionId, house.domain, [reading])).account(p.bank, p.last4);
    if (!account) throw new Refused("The account it is about is no longer there.");
    const [t] = await tx
        .select()
        .from(s.transactions)
        .where(and(eq(s.transactions.accountId, account.id), eq(s.transactions.reference, p.reference))),
      [f] = await tx
        .select()
        .from(s.failedPayments)
        .where(and(eq(s.failedPayments.accountId, account.id), eq(s.failedPayments.reference, p.reference)));
    if (!t && !f) throw new Refused("The record it disagrees with is no longer there.");

    let transactionId: string | null = null,
      said: string;
    const replaced = [t?.emailId];
    if (reading.result === "failed") {
      const row = asFailed(account, p, e.id, reading.why);
      if (t) {
        await tx.update(s.emails).set({ transactionId: null }).where(eq(s.emails.transactionId, t.id));
        await tx.delete(s.transactions).where(eq(s.transactions.id, t.id));
      }
      if (f) {
        replaced.push(f.emailId);
        await tx
          .update(s.failedPayments)
          .set({ ...row, id: f.id })
          .where(eq(s.failedPayments.id, f.id));
      } else await tx.insert(s.failedPayments).values(row);
      said = t
        ? `the bank refused it, so ${naira(t.amount)} ${t.kind === "credit" ? "in" : "out"} no longer counts`
        : "the details of a refused payment";
    } else {
      const row = { ...asTransaction(account, p, e.id), enteredBy: v.userId, enteredWhy: why };
      if (t) {
        await tx
          .update(s.transactions)
          .set({ ...row, id: t.id })
          .where(eq(s.transactions.id, t.id));
        said = differences(t, p).join(", ");
      } else {
        replaced.push(f.emailId);
        await tx.delete(s.failedPayments).where(eq(s.failedPayments.id, f.id));
        await tx.insert(s.transactions).values(row);
        said = `it went through, so ${naira(p.amount)} ${p.kind === "credit" ? "in" : "out"} now counts`;
      }
      transactionId = t?.id ?? row.id;
    }
    const settled = { settledBy: v.userId, settledAt: new Date() };
    await tx
      .update(s.emails)
      .set({ result: reading.result === "failed" ? "failed" : "posted", transactionId, ...settled, settledWhy: why })
      .where(eq(s.emails.id, e.id));
    for (const old of replaced) {
      if (!old || old === e.id) continue;
      // Read against the new record, so that it says how the two differ if somebody takes it up again.
      const [o] = await tx.select().from(s.emails).where(eq(s.emails.id, old)),
        its = readStored(o),
        now = (await recordsFor(tx, v.institutionId, house.domain, [its])).decide(its);
      await tx
        .update(s.emails)
        .set({
          result: "dismissed",
          reason: now.result === "held" ? now.reason : "conflict",
          why: now.result === "posted" || now.result === "failed" ? o.why : now.why,
          transactionId,
          ...settled,
          settledWhy: `Another email about ${p.reference} was used instead. ${why}`,
        })
        .where(eq(s.emails.id, o.id));
    }
    await refreshAlerts(tx, [account.companyId]);
    await record(tx, v, "held", `Corrected ${p.reference}: ${said}. ${why}`, account.companyId);
    return { transactionId, companyId: account.companyId };
  });
}

/** Undoes a person's own decision, so a slip never needs a database fix. The email goes back to waiting. */
export async function undoSettled(db: Db, v: Viewer, id: unknown) {
  assertLead(v);
  if (!isId(id)) throw new NotFound("That email");
  return together(db, async (tx) => {
    await lock(tx, v.institutionId);
    const [e] = await tx
      .select()
      .from(s.emails)
      .where(and(eq(s.emails.id, id), eq(s.emails.institutionId, v.institutionId)));
    if (!e) throw new NotFound("That email");
    if (!e.settledAt || !e.reason) throw new Refused("Only a decision made by a person can be undone.");
    if (e.reason === "conflict" && e.result !== "dismissed")
      throw new Refused("This email took the place of another one. Undo the decision on that one instead.");
    let companyId: string | undefined;
    if (e.result === "posted" && e.transactionId) {
      const others = await tx
        .select({ id: s.emails.id })
        .from(s.emails)
        .where(and(eq(s.emails.transactionId, e.transactionId), eq(s.emails.result, "copy")));
      if (others.length) throw new Refused("Another email has since confirmed this transaction, so it stays.");
      const [t] = await tx
        .delete(s.transactions)
        .where(and(eq(s.transactions.id, e.transactionId), eq(s.transactions.emailId, e.id)))
        .returning({ companyId: s.transactions.companyId });
      companyId = t?.companyId;
    }
    await tx
      .update(s.emails)
      .set({ result: "held", transactionId: null, settledBy: null, settledAt: null, settledWhy: null })
      .where(eq(s.emails.id, e.id));
    if (companyId) await refreshAlerts(tx, [companyId]);
    await record(tx, v, "held", `Undid the decision on “${e.subject}”`, companyId);
  });
}

/**
 * What the figures say about a held email. If the bank's next balance matches ours, no money moved. If it is off by
 * an amount that fits, that is probably the missing amount. It is a hint for a person, and is never filled in by itself.
 */
export type Evidence =
  | { say: "no-movement"; next: Entry }
  | { say: "moved"; next: Entry; amount: Kobo; kind: "credit" | "debit" }
  | { say: "unknown" };
export function evidence(entries: Entry[], accountId: string, at: Date, kind: Parts["kind"]): Evidence {
  const given = entries.filter((e) => e.accountId === accountId && e.reported !== null),
    next = given.find((e) => e.at > at),
    before = given.findLast((e) => e.at <= at);
  if (!next) return { say: "unknown" };
  const change = next.reported! - next.estimate - (before ? before.reported! - before.estimate : 0);
  if (!change) return { say: "no-movement", next };
  const went = change > 0 ? "credit" : "debit";
  return kind && kind !== went ? { say: "unknown" } : { say: "moved", next, amount: Math.abs(change), kind: went };
}

/**
 * For two emails that contradict each other: which one the bank's next balance bears out. `now` is what the record
 * does to the balance, and `here` is what this email says it did. A refused payment does nothing.
 */
export function bornOut(
  entries: Entry[],
  accountId: string,
  had: { id: string; at: Date },
  now: Kobo,
  here: Kobo,
): { fits: "record" | "email"; next: Entry } | null {
  if (now === here) return null;
  const own = entries.filter((e) => e.accountId === accountId),
    at = own.findIndex((e) => e.id === had.id),
    until = at >= 0 ? at : own.findLastIndex((e) => e.at <= had.at) + 1,
    next = own.slice(at >= 0 ? at + 1 : until).find((e) => e.reported !== null),
    before = own.slice(0, until).findLast((e) => e.reported !== null);
  if (!next) return null;
  const change = next.reported! - next.estimate - (before ? before.reported! - before.estimate : 0);
  return change === 0 ? { fits: "record", next } : change === here - now ? { fits: "email", next } : null;
}
