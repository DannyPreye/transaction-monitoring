import { randomUUID } from "node:crypto";
import { and, count as howMany, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { limitsSchema, withDefaults, type Limits } from "@/lib/limits";
import { count, naira } from "@/lib/money";
import { checkAll } from "@/lib/rules";
import { assertLead, companyFor, isId, NotFound, visible, type Viewer } from "./access";
import { booksById } from "./books";
import { chunks, lock, record, together } from "./store";

const RANK = { watch: 0, high: 1, critical: 2 };

/**
 * Works out every alert again from the figures and brings the saved ones into line. Running it twice changes nothing.
 * New ones are added, ones that no longer apply are withdrawn (their notes stay), and one that was resolved opens
 * again only if it got worse.
 */
export async function refreshAlerts(tx: Db, companyIds: string[]) {
  if (!companyIds.length) return;
  const books = await booksById(tx, companyIds),
    saved = await tx.select().from(s.alerts).where(inArray(s.alerts.companyId, companyIds)),
    links = saved.length
      ? await tx
          .select()
          .from(s.alertTransactions)
          .where(
            inArray(
              s.alertTransactions.alertId,
              saved.map((a) => a.id),
            ),
          )
      : [],
    linked = Map.groupBy(links, (l) => l.alertId);
  const add: (typeof s.alerts.$inferInsert & { id: string })[] = [],
    join: (typeof s.alertTransactions.$inferInsert)[] = [];
  for (const b of books) {
    const raised = new Map(checkAll(b).map((a) => [a.key, a])),
      mine = saved.filter((a) => a.companyId === b.id);
    for (const a of raised.values()) {
      const had = mine.find((m) => m.key === a.key),
        values = {
          rule: a.rule,
          severity: a.severity,
          title: a.title,
          why: a.why,
          facts: a.facts,
          startedAt: a.from,
          endedAt: a.to,
          ongoing: a.ongoing,
        };
      if (!had) {
        const id = randomUUID();
        add.push({ id, companyId: b.id, key: a.key, ...values });
        join.push(...a.ids.map((transactionId) => ({ alertId: id, transactionId })));
        continue;
      }
      const now = new Set(a.ids),
        before = new Set((linked.get(had.id) ?? []).map((l) => l.transactionId)),
        extra = a.ids.filter((i) => !before.has(i)),
        same =
          !had.withdrawnAt &&
          !extra.length &&
          now.size === before.size &&
          had.why === a.why &&
          had.title === a.title &&
          had.severity === a.severity &&
          had.ongoing === a.ongoing &&
          had.endedAt.getTime() === a.to.getTime() &&
          JSON.stringify(had.facts) === JSON.stringify(a.facts);
      if (same) continue;
      const worse = had.status === "resolved" && (RANK[a.severity] > RANK[had.severity] || extra.length > 0);
      await tx
        .update(s.alerts)
        .set({ ...values, withdrawnAt: null, updatedAt: new Date(), ...(worse ? { status: "open" as const } : {}) })
        .where(eq(s.alerts.id, had.id));
      const drop = [...before].filter((i) => !now.has(i));
      for (const some of chunks(drop))
        await tx
          .delete(s.alertTransactions)
          .where(and(eq(s.alertTransactions.alertId, had.id), inArray(s.alertTransactions.transactionId, some)));
      join.push(...extra.map((transactionId) => ({ alertId: had.id, transactionId })));
      if (worse)
        await tx.insert(s.notes).values({
          companyId: b.id,
          alertId: had.id,
          kind: "system",
          body: "New information made this worse, so it was opened again.",
        });
    }
    const gone = mine.filter((m) => !m.withdrawnAt && !raised.has(m.key)).map((m) => m.id);
    for (const some of chunks(gone))
      await tx.update(s.alerts).set({ withdrawnAt: new Date(), ongoing: false }).where(inArray(s.alerts.id, some));
  }
  for (const some of chunks(add)) await tx.insert(s.alerts).values(some);
  for (const some of chunks(join, 1000)) await tx.insert(s.alertTransactions).values(some);
}

const words = z.string().trim().min(3, "Write a few words.").max(2000, "Use 2,000 characters or fewer.");

/** One alert, if this person may see its company. */
export async function alertFor(db: Db, v: Viewer, id: unknown) {
  if (!isId(id)) throw new NotFound("That alert");
  const [a] = await db
    .select()
    .from(s.alerts)
    .where(and(eq(s.alerts.id, id), visible(v, s.alerts.companyId)));
  if (!a) throw new NotFound("That alert");
  return a;
}

const SAY = { open: "open again", looking: "under review", resolved: "resolved" };
export const moveInput = z.object({
  status: z.enum(["open", "looking", "resolved"]),
  /** Closing something needs a reason, so whoever reads it later knows what was found. */
  note: z.string().trim().max(2000, "Use 2,000 characters or fewer."),
});
/** Changes the status of one alert, or of several of the same kind at once. */
export async function moveAlerts(db: Db, v: Viewer, ids: string[], raw: unknown) {
  const { status, note: why } = moveInput
    .refine((x) => x.status !== "resolved" || x.note.length >= 3, {
      path: ["note"],
      message: "Say what was found, so the next person knows.",
    })
    .parse(raw);
  if (!ids.length || ids.length > 500 || !ids.every(isId)) throw new NotFound("That alert");
  return together(db, async (tx) => {
    const found = await tx
      .select({ id: s.alerts.id, companyId: s.alerts.companyId, title: s.alerts.title })
      .from(s.alerts)
      .where(and(inArray(s.alerts.id, ids), visible(v, s.alerts.companyId)));
    if (found.length !== new Set(ids).size) throw new NotFound("That alert");
    await tx.update(s.alerts).set({ status, updatedAt: new Date() }).where(inArray(s.alerts.id, ids));
    await tx.insert(s.notes).values(
      found.map((a) => ({
        companyId: a.companyId,
        alertId: a.id,
        kind: "status" as const,
        body: `Marked as ${SAY[status]}.${why ? ` ${why}` : ""}`,
        authorId: v.userId,
      })),
    );
    await record(
      tx,
      v,
      "alert",
      found.length === 1 ? `“${found[0].title}” ${SAY[status]}` : `${count(found.length, "alert")} ${SAY[status]}`,
      found[0].companyId,
    );
    return found.length;
  });
}

export const noteInput = z.object({
  body: words,
  kind: z.enum(["note", "action"]).default("note"),
  dueOn: z
    .union([z.literal("").transform(() => null), z.iso.date("Choose a date.")])
    .nullish()
    .transform((x) => x ?? null),
});
/** Adds a note or a planned action to a company, or to one of its alerts. */
export async function addNote(db: Db, v: Viewer, on: { companyId?: string; alertId?: string }, raw: unknown) {
  const input = noteInput.parse(raw),
    alert = on.alertId ? await alertFor(db, v, on.alertId) : null,
    companyId = alert?.companyId ?? (await companyFor(db, v, on.companyId)).id;
  await db.insert(s.notes).values({
    ...input,
    dueOn: input.kind === "action" ? input.dueOn : null,
    companyId,
    alertId: alert?.id,
    authorId: v.userId,
  });
  await record(
    db,
    v,
    "note",
    `${input.kind === "action" ? "Planned an action" : "Wrote a note"}: ${input.body.slice(0, 120)}`,
    companyId,
  );
}
/** Ticks a planned action off, or puts it back. */
export async function toggleAction(db: Db, v: Viewer, id: unknown) {
  if (!isId(id)) throw new NotFound("That action");
  const [n] = await db
    .select()
    .from(s.notes)
    .where(and(eq(s.notes.id, id), eq(s.notes.kind, "action"), visible(v, s.notes.companyId)));
  if (!n) throw new NotFound("That action");
  await db
    .update(s.notes)
    .set({ doneAt: n.doneAt ? null : new Date() })
    .where(eq(s.notes.id, n.id));
  return !n.doneAt;
}

/** Changes a company's limits, then works its alerts out again. */
export async function setLimits(db: Db, v: Viewer, companyId: unknown, raw: unknown) {
  assertLead(v);
  const c = await companyFor(db, v, companyId),
    next: Limits = limitsSchema.parse(raw),
    old = withDefaults(c.limits);
  return together(db, async (tx) => {
    await lock(tx, v.institutionId);
    await tx.update(s.companies).set({ limits: next }).where(eq(s.companies.id, c.id));
    await refreshAlerts(tx, [c.id]);
    const changed = (Object.keys(next) as (keyof Limits)[]).filter((k) => next[k] !== old[k]);
    if (changed.length)
      await record(
        tx,
        v,
        "limits",
        `Changed ${c.name}'s limits: ${changed.map((k) => (k === "floor" || k === "large" ? `${LIMIT_NAMES[k]} ${naira(old[k])} to ${naira(next[k])}` : `${LIMIT_NAMES[k]} ${old[k]} to ${next[k]}`)).join(", ")}`,
        c.id,
      );
    const [{ n }] = await tx
      .select({ n: howMany() })
      .from(s.alerts)
      .where(and(eq(s.alerts.companyId, c.id), isNull(s.alerts.withdrawnAt)));
    return { changed: changed.length, alerts: n };
  });
}
export const LIMIT_NAMES: Record<keyof Limits, string> = {
  floor: "minimum balance",
  large: "largest single payment",
  passShare: "share that leaves again",
  passMinutes: "minutes before it leaves",
  passTimes: "times it happens",
  jumpTimes: "times the usual",
  unlikeTimes: "times the largest earlier payment",
  drainDays: "days in a row",
  payeeShare: "share to one payee",
  incomeDrop: "drop in income",
};
