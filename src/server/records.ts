import "server-only";
import { and, asc, count, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import * as s from "@/db/schema";
import { openingFrom } from "@/lib/opening";
import type { Became } from "@/lib/results";
import { unpack } from "@/lib/stored";
import { assertLead, isId, NotFound, visible, type Viewer } from "./access";
import { alertFor } from "./alerts";
import type { Account, CompanyBooks } from "./books";
import { oneBook } from "./view";

/** Shows the "not found" page for a record that is missing or belongs to somebody else. */
export async function orMissing<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (e) {
    if (e instanceof NotFound) notFound();
    throw e;
  }
}

const emailColumns = {
  id: s.emails.id,
  sender: s.emails.sender,
  recipient: s.emails.recipient,
  subject: s.emails.subject,
  sentAt: s.emails.sentAt,
  html: s.emails.html,
  body: s.emails.body,
  forwardedBy: s.emails.forwardedBy,
  result: s.emails.result,
  reason: s.emails.reason,
  row: s.emails.row,
};
/** Every place an email turned up: the file, and its position in it. */
const arrivals = async (emailId: string) =>
  (await getDb())
    .select({
      importId: s.imports.id,
      fileName: s.imports.fileName,
      format: s.imports.format,
      importedAt: s.imports.importedAt,
      position: s.importLines.position,
      result: s.importLines.result,
    })
    .from(s.importLines)
    .innerJoin(s.imports, eq(s.imports.id, s.importLines.importId))
    .where(eq(s.importLines.emailId, emailId))
    .orderBy(asc(s.imports.importedAt), asc(s.importLines.position));
export type Arrival = Awaited<ReturnType<typeof arrivals>>[number];
export type SourceEmail = {
  id: string;
  sender: string;
  recipient: string | null;
  subject: string;
  sentAt: Date | null;
  html: boolean;
  body: string;
  forwardedBy: string | null;
  row: number | null;
  arrivals: Arrival[];
};

/** One transaction, the email it came from, other emails about it, and its alerts. */
export async function transactionFor(v: Viewer, id: string) {
  if (!isId(id)) throw new NotFound("That transaction");
  const db = await getDb(),
    [t] = await db
      .select({
        companyId: s.transactions.companyId,
        emailId: s.transactions.emailId,
        enteredWhy: s.transactions.enteredWhy,
        enteredBy: s.user.name,
      })
      .from(s.transactions)
      .leftJoin(s.user, eq(s.user.id, s.transactions.enteredBy))
      .where(and(eq(s.transactions.id, id), visible(v, s.transactions.companyId)));
  if (!t) throw new NotFound("That transaction");
  const [book, about, alerts] = await Promise.all([
      oneBook(v, t.companyId),
      db.select(emailColumns).from(s.emails).where(eq(s.emails.transactionId, id)).orderBy(asc(s.emails.sentAt)),
      db
        .select({
          id: s.alerts.id,
          rule: s.alerts.rule,
          title: s.alerts.title,
          severity: s.alerts.severity,
          status: s.alerts.status,
        })
        .from(s.alertTransactions)
        .innerJoin(s.alerts, eq(s.alerts.id, s.alertTransactions.alertId))
        .where(and(eq(s.alertTransactions.transactionId, id), isNull(s.alerts.withdrawnAt)))
        .orderBy(desc(s.alerts.severity), desc(s.alerts.startedAt)),
    ]),
    source = about.find((e) => e.id === t.emailId)!,
    at = book.entries.findIndex((e) => e.id === id);
  return {
    ...t,
    book,
    entry: book.entries[at],
    before: book.entries[at - 1] ?? null,
    after: book.entries[at + 1] ?? null,
    source: { ...source, arrivals: await arrivals(source.id) } satisfies SourceEmail,
    /** It was chosen by a person over another email that contradicts it. */ chosen: source.reason === "conflict",
    others: about.filter((e) => e.id !== t.emailId && e.result !== "dismissed"),
    aside: about.filter((e) => e.id !== t.emailId && e.result === "dismissed"),
    alerts,
  };
}

/** A payment the bank refused, with its email. */
export async function refusedFor(v: Viewer, companyId: string, reference: string) {
  const db = await getDb(),
    [f] = await db
      .select({ id: s.failedPayments.id, emailId: s.failedPayments.emailId, why: s.failedPayments.why })
      .from(s.failedPayments)
      .where(
        and(
          eq(s.failedPayments.companyId, companyId),
          eq(s.failedPayments.reference, reference),
          visible(v, s.failedPayments.companyId),
        ),
      );
  if (!f) return null;
  const [e] = await db.select(emailColumns).from(s.emails).where(eq(s.emails.id, f.emailId));
  return { ...f, source: { ...e, arrivals: await arrivals(e.id) } satisfies SourceEmail };
}

/** Notes and planned actions, newest first, for a company or for one alert. */
export const notesFor = async (v: Viewer, on: { companyId: string } | { alertId: string }) =>
  (await getDb())
    .select({
      id: s.notes.id,
      kind: s.notes.kind,
      body: s.notes.body,
      dueOn: s.notes.dueOn,
      doneAt: s.notes.doneAt,
      at: s.notes.createdAt,
      author: s.user.name,
      alertId: s.notes.alertId,
      alertTitle: s.alerts.title,
    })
    .from(s.notes)
    .leftJoin(s.user, eq(s.user.id, s.notes.authorId))
    .leftJoin(s.alerts, eq(s.alerts.id, s.notes.alertId))
    .where(
      and(
        "alertId" in on ? eq(s.notes.alertId, on.alertId) : eq(s.notes.companyId, on.companyId),
        visible(v, s.notes.companyId),
      ),
    )
    .orderBy(desc(s.notes.createdAt))
    .limit(100);
export type NoteRow = Awaited<ReturnType<typeof notesFor>>[number];

/** One alert with its company, its transactions, and how many others there are like it. */
export async function alertWith(v: Viewer, id: string) {
  const db = await getDb(),
    alert = await alertFor(db, v, id),
    [book, links, like] = await Promise.all([
      oneBook(v, alert.companyId),
      db
        .select({ id: s.alertTransactions.transactionId })
        .from(s.alertTransactions)
        .where(eq(s.alertTransactions.alertId, id)),
      db
        .select({ id: s.alerts.id })
        .from(s.alerts)
        .where(
          and(
            eq(s.alerts.companyId, alert.companyId),
            eq(s.alerts.rule, alert.rule),
            isNull(s.alerts.withdrawnAt),
            visible(v, s.alerts.companyId),
          ),
        )
        .orderBy(desc(s.alerts.startedAt)),
    ]),
    about = new Set(links.map((l) => l.id)),
    at = like.findIndex((a) => a.id === id);
  return {
    alert,
    book,
    entries: book.entries.filter((e) => about.has(e.id)),
    refused:
      alert.rule === "failed-payment"
        ? await refusedFor(v, alert.companyId, alert.key.split(":").slice(2).join(":"))
        : null,
    like: like.length,
    newer: like[at - 1]?.id,
    older: at < 0 ? undefined : like[at + 1]?.id,
  };
}

/* ---- Imports and the emails in them, for leads ---- */
const inHouse = (v: Viewer) => {
  assertLead(v);
  return eq(s.emails.institutionId, v.institutionId);
};
/**
 * What became of an email by now. An import only says how it began: one that had to wait may have been recorded since.
 * A copy of an email that was here already stays a copy, whatever became of the first one.
 */
const became = sql<Became>`case when ${s.importLines.result} in ('repeat', 'unreadable') or ${s.emails.id} is null
  then ${s.importLines.result}::text else ${s.emails.result}::text end`;
/** Past imports, the newest first, with what became of the emails in each. */
export async function importsFor(v: Viewer) {
  assertLead(v);
  const db = await getDb(),
    rows = await db
      .select({
        id: s.imports.id,
        fileName: s.imports.fileName,
        format: s.imports.format,
        importedAt: s.imports.importedAt,
        by: s.user.name,
        result: became,
        n: count(),
      })
      .from(s.imports)
      .innerJoin(s.importLines, eq(s.importLines.importId, s.imports.id))
      .leftJoin(s.emails, eq(s.emails.id, s.importLines.emailId))
      .leftJoin(s.user, eq(s.user.id, s.imports.importedBy))
      .where(eq(s.imports.institutionId, v.institutionId))
      .groupBy(s.imports.id, s.user.name, became)
      .orderBy(desc(s.imports.importedAt));
  return [...Map.groupBy(rows, (r) => r.id).values()].slice(0, 50).map((some) => ({
    id: some[0].id,
    fileName: some[0].fileName,
    format: some[0].format,
    importedAt: some[0].importedAt,
    by: some[0].by,
    counts: Object.fromEntries(some.map((r) => [r.result, r.n])) as Partial<Record<Became, number>>,
    total: some.reduce((a, r) => a + r.n, 0),
  }));
}
/** One import, line by line. */
export async function importWith(v: Viewer, id: string) {
  assertLead(v);
  if (!isId(id)) throw new NotFound("That import");
  const db = await getDb(),
    [file] = await db
      .select({
        id: s.imports.id,
        fileName: s.imports.fileName,
        format: s.imports.format,
        importedAt: s.imports.importedAt,
        by: s.user.name,
      })
      .from(s.imports)
      .leftJoin(s.user, eq(s.user.id, s.imports.importedBy))
      .where(and(eq(s.imports.id, id), eq(s.imports.institutionId, v.institutionId)));
  if (!file) throw new NotFound("That import");
  const lines = await db
    .select({
      position: s.importLines.position,
      result: became,
      waited: sql<boolean>`${s.importLines.result} = 'held'`,
      why: sql<string | null>`case when ${became} = 'repeat' then ${s.importLines.why}
        else coalesce(${s.emails.settledWhy}, ${s.emails.why}, ${s.importLines.why}) end`,
      emailId: s.importLines.emailId,
      subject: s.emails.subject,
      sender: s.emails.sender,
      transactionId: s.emails.transactionId,
      reference: s.transactions.reference,
      kind: s.transactions.kind,
      amount: s.transactions.amount,
    })
    .from(s.importLines)
    .leftJoin(s.emails, eq(s.emails.id, s.importLines.emailId))
    .leftJoin(s.transactions, eq(s.transactions.id, s.emails.transactionId))
    .where(eq(s.importLines.importId, id))
    .orderBy(asc(s.importLines.position));
  return { ...file, lines };
}

/** Emails that wait for a person, and the latest ones a person decided. */
export async function heldFor(v: Viewer) {
  const mine = inHouse(v),
    db = await getDb(),
    columns = {
      id: s.emails.id,
      subject: s.emails.subject,
      sender: s.emails.sender,
      sentAt: s.emails.sentAt,
      result: s.emails.result,
      reason: s.emails.reason,
      why: s.emails.why,
      parts: s.emails.parts,
      settledAt: s.emails.settledAt,
      settledWhy: s.emails.settledWhy,
      settledBy: s.user.name,
    },
    waiting = await db
      .select(columns)
      .from(s.emails)
      .leftJoin(s.user, eq(s.user.id, s.emails.settledBy))
      .where(and(mine, eq(s.emails.result, "held")))
      .orderBy(desc(s.emails.sentAt)),
    decided = await db
      .select(columns)
      .from(s.emails)
      .leftJoin(s.user, eq(s.user.id, s.emails.settledBy))
      .where(and(mine, isNotNull(s.emails.settledAt)))
      .orderBy(desc(s.emails.settledAt))
      .limit(20);
  return { waiting, decided };
}

/**
 * What waits for a person about one company. Payments from before the opening balance get a suggestion with them: where
 * the account would have to start for them to count, going by the balances the bank printed.
 */
export async function heldAbout(v: Viewer, b: CompanyBooks) {
  if (v.role !== "lead") return { total: 0, early: [] };
  const rows = await (
      await getDb()
    )
      .select({ reason: s.emails.reason, parts: s.emails.parts })
      .from(s.emails)
      .where(and(inHouse(v), eq(s.emails.result, "held"))),
    mine = rows.map((r) => ({ reason: r.reason, parts: unpack(r.parts) })),
    about = (a: Account) => mine.filter((r) => r.parts.bank === a.bank && r.parts.last4 === a.last4);
  return {
    total: b.accounts.reduce((n, a) => n + about(a).length, 0),
    early: b.accounts.flatMap((account) => {
      const parts = about(account).flatMap((r) => (r.reason === "early" ? [r.parts] : [])),
        first = parts.flatMap((p) => (p.occurredAt ? [p.occurredAt] : [])).sort((x, y) => x.getTime() - y.getTime())[0];
      return parts.length ? [{ account, n: parts.length, first, worked: openingFrom(parts) }] : [];
    }),
  };
}

/** Any one email, whatever became of it. */
export async function emailWith(v: Viewer, id: string) {
  const mine = inHouse(v);
  if (!isId(id)) throw new NotFound("That email");
  const db = await getDb(),
    [e] = await db
      .select({
        ...emailColumns,
        why: s.emails.why,
        parts: s.emails.parts,
        transactionId: s.emails.transactionId,
        settledAt: s.emails.settledAt,
        settledWhy: s.emails.settledWhy,
        settledBy: s.user.name,
      })
      .from(s.emails)
      .leftJoin(s.user, eq(s.user.id, s.emails.settledBy))
      .where(and(eq(s.emails.id, id), mine));
  if (!e) throw new NotFound("That email");
  return { ...e, arrivals: await arrivals(e.id) };
}

/* ---- Settings ---- */
/** Who can sign in here, and what each of them may see. */
export async function peopleFor(v: Viewer) {
  assertLead(v);
  const db = await getDb(),
    people = await db
      .select({ id: s.user.id, name: s.user.name, email: s.user.email, role: s.user.role })
      .from(s.user)
      .where(
        and(
          // In a portfolio that someone made, only they can get in.
          v.own ? eq(s.user.id, v.userId) : eq(s.user.institutionId, v.institutionId),
          isNull(s.user.disabledAt),
        ),
      )
      .orderBy(asc(s.user.createdAt)),
    given = await db
      .select({ userId: s.userCompanies.userId, name: s.companies.name })
      .from(s.userCompanies)
      .innerJoin(s.companies, eq(s.companies.id, s.userCompanies.companyId))
      .where(eq(s.companies.institutionId, v.institutionId));
  return people.map((p) => ({ ...p, companies: given.filter((g) => g.userId === p.id).map((g) => g.name) }));
}
/** The latest things people did here. */
export async function activityFor(v: Viewer, most = 40) {
  assertLead(v);
  return (await getDb())
    .select({ id: s.activity.id, summary: s.activity.summary, at: s.activity.at, by: s.user.name })
    .from(s.activity)
    .leftJoin(s.user, eq(s.user.id, s.activity.actorId))
    .where(eq(s.activity.institutionId, v.institutionId))
    .orderBy(desc(s.activity.at))
    .limit(most);
}
