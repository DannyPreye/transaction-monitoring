import { createHash } from "node:crypto";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { togetherFacts } from "@/lib/facts";
import { figuresIn } from "@/lib/figures";
import { count } from "@/lib/money";
import { plainWords } from "@/lib/plain-report";
import { compose, type Report, type ReportNote, type Words } from "@/lib/report";
import { isId, NotFound, visible, type Viewer } from "./access";
import { subject } from "./ai/insight";
import { aiWords } from "./ai/report";
import type { CompanyBooks } from "./books";
import { limitUse } from "./signin";
import { record } from "./store";

/** Raise this when the instructions to AI change, so that reports from before count as out of date. */
const VERSION = 1;
/** Raise this when words and figures are put together in another way. The words are then used again, not paid for again. */
const LAYOUT = 2;
const hash = (...of: unknown[]) => createHash("sha256").update(JSON.stringify(of)).digest("hex");

/** Everything a report on one company or on the whole portfolio is made from, as it stands now. */
async function gather(db: Db, v: Viewer, books: CompanyBooks[], wanted: string | null) {
  const active = books.filter((b) => b.entries.length),
    // A portfolio with one company that has transactions is a report on that company.
    companyId = wanted ?? (active.length === 1 ? active[0].id : null),
    { about, names, ...facts } = subject(v, books, companyId),
    list = about.filter((b) => b.entries.length),
    more = companyId ? "" : `\n\n=====\n\n${togetherFacts(list)}`,
    text = facts.text + more,
    known = { ...facts.known, general: [...facts.known.general, ...figuresIn(more)] },
    ids = list.map((b) => b.id),
    [alerts, notes] = await Promise.all([
      db
        .select()
        .from(s.alerts)
        .where(and(inArray(s.alerts.companyId, ids), visible(v, s.alerts.companyId), isNull(s.alerts.withdrawnAt)))
        .orderBy(desc(s.alerts.startedAt)),
      db
        .select({
          companyId: s.notes.companyId,
          kind: s.notes.kind,
          body: s.notes.body,
          dueOn: s.notes.dueOn,
          doneAt: s.notes.doneAt,
          at: s.notes.createdAt,
          author: s.user.name,
          alertTitle: s.alerts.title,
        })
        .from(s.notes)
        .leftJoin(s.user, eq(s.user.id, s.notes.authorId))
        .leftJoin(s.alerts, eq(s.alerts.id, s.notes.alertId))
        .where(
          and(
            inArray(s.notes.companyId, ids),
            visible(v, s.notes.companyId),
            inArray(s.notes.kind, ["note", "action"]),
          ),
        )
        .orderBy(desc(s.notes.createdAt))
        .limit(200),
    ]),
    factsHash = hash(VERSION, text);
  return {
    companyId,
    names,
    text,
    known,
    books: list,
    ids,
    factsHash,
    whole: hash(
      LAYOUT,
      factsHash,
      alerts.map((a) => [a.key, a.status]),
      notes,
    ),
    /** Puts words and figures together. */
    with: (words: Words, model: string | null): Report =>
      compose({
        institution: v.institution,
        by: v.name,
        at: new Date(),
        books: list,
        without: about.filter((b) => !b.entries.length).map((b) => b.name),
        alerts,
        notes: Map.groupBy(notes as (ReportNote & { companyId: string })[], (n) => n.companyId),
        names,
        words,
        model,
      }),
  };
}

/** Reports this person may open: only those in which every company is one they can see. */
const mine = (v: Viewer, books: CompanyBooks[]) =>
  and(
    eq(s.reports.institutionId, v.institutionId),
    sql`${s.reports.scope} <@ ${JSON.stringify(books.map((b) => b.id))}::jsonb`,
  );
const on = (companyId: string | null) => (companyId ? eq(s.reports.companyId, companyId) : isNull(s.reports.companyId));
const newest = async (db: Db, v: Viewer, books: CompanyBooks[], companyId: string | null) =>
  (
    await db
      .select()
      .from(s.reports)
      .where(and(mine(v, books), on(companyId)))
      .orderBy(desc(s.reports.createdAt))
      .limit(1)
  ).at(0);

export type ShownReport = {
  /** Empty when nothing was saved: fixed rules put it together just now. */ id: string | null;
  report: Report;
  /** Nothing in it has changed since. */ current: boolean;
};
/** The report to show: the newest one AI wrote, or until there is one, what fixed rules make of the figures. */
export async function reportOn(
  db: Db,
  v: Viewer,
  books: CompanyBooks[],
  companyId: string | null,
): Promise<ShownReport> {
  const x = await gather(db, v, books, companyId),
    had = await newest(db, v, books, x.companyId);
  return had
    ? { id: had.id, report: had.content, current: had.wholeHash === x.whole }
    : { id: null, report: x.with(plainWords(x.books, x.names), null), current: true };
}
/** One saved report, whatever has changed since. */
export async function savedReport(db: Db, v: Viewer, books: CompanyBooks[], id: unknown): Promise<Report> {
  const [row] = isId(id)
    ? await db
        .select({ content: s.reports.content })
        .from(s.reports)
        .where(and(mine(v, books), eq(s.reports.id, id)))
    : [];
  if (!row) throw new NotFound("That report");
  return row.content;
}
/** What was written before, the newest first. */
export const earlierReports = (db: Db, v: Viewer, books: CompanyBooks[], companyId: string | null) =>
  db
    .select({
      id: s.reports.id,
      at: s.reports.createdAt,
      by: s.user.name,
      from: sql<string>`${s.reports.content}->>'from'`,
      to: sql<string>`${s.reports.content}->>'to'`,
    })
    .from(s.reports)
    .leftJoin(s.user, eq(s.user.id, s.reports.createdBy))
    .where(and(mine(v, books), on(companyId)))
    .orderBy(desc(s.reports.createdAt))
    .limit(20);

/** Has AI write a report and saves it. Gives back its id, or the id of the last one when nothing has changed. */
export async function writeReport(
  db: Db,
  v: Viewer,
  books: CompanyBooks[],
  wanted: string | null,
  say: (step: string) => void,
): Promise<string> {
  const x = await gather(db, v, books, wanted),
    had = await newest(db, v, books, x.companyId);
  if (had?.wholeHash === x.whole) return had.id;
  await limitUse(db, "report", v.userId, 10, 60);
  say(
    `Reading ${count(
      x.books.reduce((a, b) => a + b.entries.length, 0),
      "transaction",
    )}`,
  );
  // A new observation or a resolved alert does not change the figures that AI wrote about.
  const { words, model } = had?.factsHash === x.factsHash ? had : await aiWords(db, v, x, say);
  say("Putting the report together");
  const [{ id }] = await db
    .insert(s.reports)
    .values({
      institutionId: v.institutionId,
      companyId: x.companyId,
      scope: x.ids,
      content: x.with(words, model),
      words,
      model,
      factsHash: x.factsHash,
      wholeHash: x.whole,
      createdBy: v.userId,
    })
    .returning({ id: s.reports.id });
  await record(
    db,
    v,
    "ai.report",
    `Had AI write the monitoring report on ${x.companyId ? x.books[0].name : "the portfolio"}: ${count(words.checks.claims, "statement")} checked, ${words.checks.removed.length} taken out`,
    x.companyId ?? undefined,
  );
  return id;
}
