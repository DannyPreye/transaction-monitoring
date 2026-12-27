import "server-only";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import * as s from "@/db/schema";
import { isId, NotFound, visible, type Viewer } from "./access";
import { alertFor } from "./alerts";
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
};
/** Every place an email turned up: the file, and its position in it. */
const arrivals = async (emailId: string) =>
  (await getDb())
    .select({
      importId: s.imports.id,
      fileName: s.imports.fileName,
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
    others: about.filter((e) => e.id !== t.emailId),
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
      alert.rule === "failed-payment" ? await refusedFor(v, alert.companyId, alert.key.split(":").slice(2).join(":")) : null,
    like: like.length,
    newer: like[at - 1]?.id,
    older: at < 0 ? undefined : like[at + 1]?.id,
  };
}
