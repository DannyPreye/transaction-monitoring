import { and, asc, eq, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { bankOf } from "@/lib/banks/read";
import { Mailbox, MailTrouble } from "@/lib/imap";
import { addressOf, domainOf, openEmail, openHead, type MailFile } from "@/lib/mail";
import {
  isMicrosoft,
  NO_MICROSOFT,
  signInInput,
  whatItReads,
  type Inside,
  type MailNews,
  type MailStep,
  type Writer,
} from "@/lib/mailbox";
import { count } from "@/lib/money";
import { proofOf, type Proof } from "@/lib/proof";
import { dayOf } from "@/lib/time";
import { assertLead, isId, NotFound, Refused, type Viewer } from "../access";
import { banksFor, notABank } from "../banks";
import { needsAccounts, noCounts, summed, takeIn, type Counts } from "../importing";
import { chunks, lock, record, together, type Actor } from "../store";
import { tellClock } from "./clock";
import { seal, unseal } from "./seal";
import { dial } from "./wire";

export const MOST_MAILBOXES = 10;
const MINUTE = 60_000,
  /** How many emails are looked at to say who writes to a folder. */ MOST_LOOKED_AT = 3_000,
  /** How many are gone through before what was found is saved. */ SLICE = 300,
  /** Or before that, when they are this large together. All of them are in memory until then. */ LARGE =
    8 * 1024 * 1024,
  /** How many whole emails are asked for at once. */ BATCH = 25,
  /** As much of each as is read. Notifications are a few kilobytes, and the rest is attachments. */ MOST_OF_ONE =
    512 * 1024;
type Say = (step: MailStep) => void;
type Row = typeof s.mailboxes.$inferSelect;
type SignIn = { host: string; address: string; password: string };

/** What went wrong, for a person. */
function inWords(e: MailTrouble, m: { host: string; folderName?: string }) {
  const said = e.said
    .replace(/\[[^\]]*\]|\(failure\)|https?:\S+/gi, "")
    .replace(/[^\x20-\x7e]|["“”]/g, "")
    .replace(/\s+/g, " ")
    .replace(/[\s.:]+$/, "")
    .trim()
    .slice(0, 160);
  switch (e.why) {
    case "refused":
      return isMicrosoft(m.host)
        ? NO_MICROSOFT
        : `${m.host} did not accept this address and password.${said ? ` It said “${said}”.` : ""} Use an app password, not the one you sign in with yourself.`;
    case "unreachable":
      return `There is no secure mail server at ${m.host} right now. Check the name of the server, then try again.`;
    case "busy":
      return `${m.host} is not taking sign-ins right now.${said ? ` It said “${said}”.` : ""} Wait a few minutes, then try again.`;
    case "folder":
      return `The folder ${m.folderName ?? ""} cannot be opened any more. Connect the mailbox again to choose another.`;
    case "lost":
      return `${m.host} stopped answering. Nothing is lost: the next try goes on from the same place.`;
    case "odd":
      return `${m.host} gave an answer that the app does not understand.`;
    case "sealed":
      return "The saved password cannot be opened any more. Connect the mailbox again.";
  }
}
async function inside<T>(x: SignIn, work: (box: Mailbox) => Promise<T>) {
  const box = await Mailbox.open(await dial(x.host), x.address, x.password);
  try {
    return await work(box);
  } finally {
    await box.leave();
  }
}
/** Something a person is waiting for, with trouble turned into words. */
async function plainly<T>(x: { host: string }, work: () => Promise<T>) {
  try {
    return await work();
  } catch (e) {
    if (!(e instanceof MailTrouble)) throw e;
    console.warn(`Mailbox at ${x.host}: ${e.message}`);
    throw new Refused(inWords(e, x));
  }
}

type Head = { uid: number; from: string; address: string; subject: string; sentAt: Date | null; proof: Proof };
async function headsOf(box: Mailbox, uids: number[]) {
  const out: Head[] = [];
  for (const [uid, raw] of await box.heads(uids)) {
    const h = await openHead(raw),
      address = addressOf(h.from);
    if (address) out.push({ ...h, uid, address, proof: proofOf(h.results, domainOf(address)) });
  }
  return out.sort((a, b) => a.uid - b.uid);
}

/* ---- Connecting ---- */
type Ticket = SignIn & {
  folder: string;
  folderName: string;
  since: string;
  /** The organisation's own domain. */ house: string;
  /** Everyone who was seen, and the ones that the mailbox's server could not confirm. */ seen: string[];
  doubt: string[];
  until: number;
};
const ticketFor = (v: Viewer) => `ticket ${v.userId} ${v.institutionId}`;
async function openTicket(v: Viewer, sealed: string): Promise<Ticket> {
  const said = await unseal(sealed, ticketFor(v)),
    t = said && (JSON.parse(said) as Ticket);
  if (!t || t.until < Date.now()) throw new Refused("It has been a while. Sign in to the mailbox again.");
  return t;
}

/** Words that a bank's alerts have in their subject, or the bank in its name. */
const ALERT = /bank\b|\bbank|\b(?:transactions?|credit(?:ed)?|debit(?:ed)?|account statement)\b/i,
  PASSED_ON = /^\s*(?:fwd?|fw)\s*:/i;
const ticketInput = z.string().min(1).max(500_000),
  againInput = z.object({
    ticket: ticketInput,
    folder: z.string().max(1000),
    since: z.iso.date("Choose a date.").refine((d) => d >= "1990-01-01", "Choose a later date."),
  });
/**
 * Signs in and says what is there: the folders, and who wrote to one of them since a day. It sees who sent each email,
 * when and what about, and opens none of them. Nothing is kept: what was typed goes back to the page, encrypted.
 */
export async function lookInside(db: Db, v: Viewer, raw: unknown, say: Say = () => {}): Promise<Inside> {
  assertLead(v);
  const again = raw && typeof raw === "object" && "ticket" in raw ? againInput.parse(raw) : null,
    login: SignIn = again ? await openTicket(v, again.ticket) : signInInput.parse(raw),
    [house, banks] = await Promise.all([domainFor(db, v), banksFor(db, v.institutionId)]),
    since = again?.since ?? (await firstDay(db, v));
  say({ say: `Signing in to ${login.host}` });
  return plainly(login, () =>
    inside(login, async (box) => {
      const folders = await box.folders(),
        folder = folders.find((f) => f.id === again?.folder) ?? folders[0];
      await box.enter(folder.id);
      const all = await box.since(since),
        look = all.slice(-MOST_LOOKED_AT),
        writers = new Map<string, Writer>(),
        /** How many emails of each look like a bank's alerts. */ alike = new Map<string, number>();
      let n = 0,
        checks = false;
      say({ say: `Looking at who writes to ${folder.name}`, n, of: look.length });
      for (const some of chunks(look, 500)) {
        for (const h of await headsOf(box, some)) {
          checks ||= h.proof !== "unsaid";
          const had = writers.get(h.address),
            // Nobody at an address like these is a bank, but they may well pass on what a bank sent.
            alert = notABank(domainOf(h.address), house)
              ? PASSED_ON.test(h.subject) && ALERT.test(h.subject)
              : ALERT.test(`${h.from} ${h.subject}`),
            alerts = (alike.get(h.address) ?? 0) + Number(alert),
            emails = (had?.emails ?? 0) + 1;
          alike.set(h.address, alerts);
          writers.set(h.address, {
            address: h.address,
            name:
              h.from
                .replace(/\s*<[^>]*>$/, "")
                .replace(h.address, "")
                .trim() ||
              had?.name ||
              "",
            emails,
            subject: h.subject.slice(0, 200) || (had?.subject ?? ""),
            last: h.sentAt?.toISOString() ?? had?.last ?? null,
            bank: had?.bank ?? bankOf(h.address, banks)?.name ?? null,
            likely: alerts * 2 > emails,
            doubt: (had?.doubt ?? true) && h.proof === "no",
          });
        }
        n += some.length;
        say({ say: `Looking at who writes to ${folder.name}`, n, of: look.length });
      }
      const list = [...writers.values()].sort(
        (a, b) =>
          Number(!!b.bank) - Number(!!a.bank) ||
          Number(b.likely) - Number(a.likely) ||
          b.emails - a.emails ||
          (a.address < b.address ? -1 : 1),
      );
      const ticket: Ticket = {
        host: login.host,
        address: login.address,
        password: login.password,
        folder: folder.id,
        folderName: folder.name,
        since,
        house,
        seen: list.map((w) => w.address),
        doubt: list.filter((w) => w.doubt).map((w) => w.address),
        until: Date.now() + 30 * MINUTE,
      };
      return {
        ticket: await seal(JSON.stringify(ticket), ticketFor(v)),
        address: login.address,
        folder: folder.id,
        folders,
        since,
        emails: all.length,
        looked: look.length,
        checks,
        writers: list,
      };
    }),
  );
}
const domainFor = async (db: Db, v: Viewer) =>
  (
    await db
      .select({ domain: s.institutions.domain })
      .from(s.institutions)
      .where(eq(s.institutions.id, v.institutionId))
  )[0].domain;
/** Where reading starts unless somebody says otherwise: with the first account here, or three months ago. */
async function firstDay(db: Db, v: Viewer) {
  const [first] = await db
    .select({ day: s.accounts.openedOn })
    .from(s.accounts)
    .where(eq(s.accounts.institutionId, v.institutionId))
    .orderBy(asc(s.accounts.openedOn))
    .limit(1);
  return first?.day ?? dayOf(new Date(Date.now() - 90 * 24 * 60 * MINUTE));
}

const passwordOf = (m: Pick<Row, "institutionId" | "host" | "address">) =>
  `mailbox ${m.institutionId} ${m.host} ${m.address}`;
const connectInput = z.object({
  ticket: ticketInput,
  /** Opens every email in the folder, */ everyone: z.boolean(),
  /** or only those from these addresses. */ senders: z.array(z.string().max(400)).max(MOST_LOOKED_AT),
  /** One that is connected already, to change what is read from it. */ again: z.string().nullish(),
});
/** Keeps a mailbox, with what may be read from it. Connecting the same one again replaces what was there. */
export async function connectMailbox(db: Db, v: Viewer, raw: unknown) {
  assertLead(v);
  const x = connectInput.parse(raw),
    t = await openTicket(v, x.ticket),
    chosen = new Set(x.everyone ? [] : x.senders),
    senders = t.seen.filter((a) => chosen.has(a)),
    domains = [...new Set(senders.map(domainOf))].filter((d) => !notABank(d, t.house));
  if (!senders.length && !x.everyone) throw new Refused("Tick at least one sender.");
  const values = {
    institutionId: v.institutionId,
    address: t.address,
    host: t.host,
    secret: await seal(t.password, passwordOf({ ...t, institutionId: v.institutionId })),
    folder: t.folder,
    folderName: t.folderName,
    everyone: x.everyone,
    senders,
    domains,
    skip: t.seen.filter((a) => !chosen.has(a) && domains.includes(domainOf(a))),
    loose: t.doubt.filter((a) => chosen.has(a)),
    since: t.since,
    validity: null,
    lastSeen: 0,
    // It is read from the start again, so what was read before must not be counted twice.
    taken: 0,
    checkedAt: null,
    pausedAt: null,
    trouble: null,
    troubleAt: null,
    stopped: false,
    busyUntil: null,
    connectedBy: v.userId,
    connectedAt: new Date(),
  };
  const id = await together(db, async (tx) => {
    await lock(tx, v.institutionId);
    const here = await tx
        .select({ id: s.mailboxes.id, address: s.mailboxes.address, folder: s.mailboxes.folder })
        .from(s.mailboxes)
        .where(eq(s.mailboxes.institutionId, v.institutionId)),
      same = here.filter((m) => m.address === t.address),
      had = same.find((m) => m.folder === t.folder) ?? same.find((m) => m.id === x.again);
    if (!had && here.length >= MOST_MAILBOXES)
      throw new Refused(`There are ${MOST_MAILBOXES} mailboxes here already. Disconnect one first.`);
    const [{ id }] = had
      ? await tx.update(s.mailboxes).set(values).where(eq(s.mailboxes.id, had.id)).returning({ id: s.mailboxes.id })
      : await tx.insert(s.mailboxes).values(values).returning({ id: s.mailboxes.id });
    await record(tx, v, "mailbox", `Connected the mailbox ${t.address}: ${whatItReads(values)}`);
    return id;
  });
  await tellClock(true);
  return id;
}

/* ---- Reading ---- */
export type Read = {
  /** How many emails were taken, and what became of them. */ emails: number;
  counts: Counts;
  /** Where to see them. Nothing when there was no news. */ importId: string | null;
  /** How many there was no time for. The next check goes on with them. */ left: number;
};
/** Whether an email from this address is opened. */
const wanted = (m: Row, address: string) =>
  m.everyone || m.senders.includes(address) || (m.domains.includes(domainOf(address)) && !m.skip.includes(address));

/**
 * Reads what is new in a mailbox since the last time. It is saved in parts, and each part says how far it got, so a
 * lost connection costs nothing. `who.userId` is empty when the app does this by itself.
 */
export async function readMailbox(
  db: Db,
  who: Actor,
  id: unknown,
  { say = () => {}, until = Infinity }: { say?: Say; /** When to stop, even if there is more. */ until?: number } = {},
): Promise<Read> {
  if (!isId(id)) throw new NotFound("That mailbox");
  const mine = and(eq(s.mailboxes.id, id), eq(s.mailboxes.institutionId, who.institutionId)),
    set = (values: Partial<Row>) => db.update(s.mailboxes).set(values).where(mine),
    soon = () => new Date(Date.now() + 5 * MINUTE),
    [m] = await db
      .update(s.mailboxes)
      .set({ busyUntil: soon() })
      .where(and(mine, or(isNull(s.mailboxes.busyUntil), lt(s.mailboxes.busyUntil, new Date()))))
      .returning();
  if (!m) {
    const [here] = await db.select({ id: s.mailboxes.id }).from(s.mailboxes).where(mine);
    throw here
      ? new Refused("This mailbox is being read at this moment. Try again in a minute.")
      : new NotFound("That mailbox");
  }
  const read: Read = { emails: 0, counts: noCounts(), importId: null, left: 0 },
    written = async () => {
      if (read.importId) await record(db, who, "import", `Read ${m.address}: ${summed(read.counts)}`);
    };
  let lines = 0;
  try {
    const password = await unseal(m.secret, passwordOf(m));
    if (password === null) throw new MailTrouble("sealed");
    say({ say: `Signing in to ${m.host}` });
    await inside({ host: m.host, address: m.address, password }, async (box) => {
      const { validity } = await box.enter(m.folder),
        // The server has numbered the folder afresh. Emails that are here already are recognised.
        after = m.validity === validity ? m.lastSeen : 0,
        all = await box.since(m.since, after);
      if (!all.length) return void (await set({ validity, lastSeen: after }));
      let n = 0;
      const tell = (more: number) => say({ say: `Reading ${m.folderName}`, n: n + more, of: all.length });
      tell(0);
      for (const some of chunks(all, SLICE)) {
        if (Date.now() > until) {
          read.left = all.length - n;
          break;
        }
        const open = (await headsOf(box, some)).filter((h) => wanted(m, h.address));
        let file: MailFile = { format: "mailbox", emails: [], broken: [] },
          size = 0,
          at = lines;
        /** Saves what was found, and that everything up to this email has been read. */
        const save = async (upTo: number) => {
          const got = file.emails.length + file.broken.length,
            part = await takeIn(
              db,
              who,
              { name: m.address, size, file },
              {
                into: read.importId,
                also: async (tx) => {
                  const still = await tx
                    .update(s.mailboxes)
                    .set({
                      validity,
                      lastSeen: upTo,
                      taken: sql`${s.mailboxes.taken} + ${got}`,
                      busyUntil: soon(),
                    })
                    .where(mine)
                    .returning({ id: s.mailboxes.id });
                  if (!still.length) throw new Refused("This mailbox was disconnected while it was being read.");
                },
              },
            );
          lines += part.saved;
          at = lines;
          read.importId = part.importId;
          read.emails += got;
          for (const [k, c] of Object.entries(part.counts)) read.counts[k as keyof Counts] += c;
          file = { format: "mailbox", emails: [], broken: [] };
          size = 0;
        };
        for (const [i, batch] of chunks(open, BATCH).entries()) {
          const got = await box.emails(
            batch.map((h) => h.uid),
            MOST_OF_ONE,
          );
          for (const h of batch) {
            const raw = got.get(h.uid);
            // Deleted by its owner since we looked.
            if (!raw) continue;
            size += raw.length;
            const position = ++at,
              email = await openEmail(Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength).toString("latin1"));
            if ("why" in email) file.broken.push({ position, why: email.why });
            else file.emails.push({ ...email, position, unproven: h.proof === "no" && !m.loose.includes(h.address) });
          }
          tell(Math.min(some.length, Math.round((((i + 1) * BATCH) / open.length) * some.length)));
          if (size > LARGE) await save(batch.at(-1)!.uid);
        }
        await save(some.at(-1)!);
        n += some.length;
        tell(0);
      }
    });
    const now = new Date();
    await set({
      // One that is not finished stays first in line.
      checkedAt: read.left ? m.checkedAt : now,
      busyUntil: null,
      trouble: null,
      troubleAt: null,
      stopped: false,
      ...(read.importId ? { newAt: now } : {}),
    });
    await written();
    return read;
  } catch (e) {
    if (!(e instanceof MailTrouble)) {
      await set({ busyUntil: null }).catch(() => {});
      throw e;
    }
    console.warn(`Mailbox at ${m.host}: ${e.message}`);
    const words = inWords(e, m);
    await written();
    await set({
      checkedAt: new Date(),
      busyUntil: null,
      trouble: words,
      troubleAt: m.troubleAt ?? new Date(),
      // A wrong password stays wrong, and asking again and again can lock somebody's mailbox.
      stopped: e.why === "refused" || e.why === "folder" || e.why === "sealed",
    });
    throw new Refused(words);
  }
}

/** What to tell the person who asked for it, and where to take them. */
export async function newsOf(db: Db, v: Viewer, r: Read): Promise<MailNews> {
  const { counts: c, emails, importId } = r,
    more = r.left ? ` ${count(r.left, "more email")} will follow by themselves.` : "",
    parts = [
      c.posted && count(c.posted, "new transaction"),
      c.failed && count(c.failed, "failed payment"),
      c.held && `${c.held} to review`,
    ].filter(Boolean);
  if (!importId)
    return {
      to: null,
      emails,
      say: `${emails ? `Nothing new: ${emails === 1 ? "its one email was" : `all ${emails} emails were`} here already.` : "No new emails from the bank."}${more}`,
    };
  return {
    to: !c.posted && !c.failed && (await needsAccounts(db, v, [importId])) ? "/setup" : `/import/${importId}`,
    emails,
    say: `${count(emails, "email")} read${parts.length ? `: ${parts.join(", ")}` : ", with no transaction in them"}.${more}`,
  };
}

/** Not the ones that somebody paused, or that have to be connected again first. */
const readable = and(isNull(s.mailboxes.pausedAt), eq(s.mailboxes.stopped, false));
export const anyToRead = async (db: Db) =>
  (await db.select({ id: s.mailboxes.id }).from(s.mailboxes).where(readable).limit(1)).length > 0;
/** Mailboxes to read now, the ones that have waited longest first. */
const due = (since: Date, institutionId?: string) =>
  and(
    readable,
    or(isNull(s.mailboxes.checkedAt), lt(s.mailboxes.checkedAt, since)),
    institutionId ? eq(s.mailboxes.institutionId, institutionId) : undefined,
  );
/** Reads every mailbox that has not been read for a while, one after the other. One that fails holds up no other. */
export async function readDue(
  db: Db,
  {
    minutes,
    userId = null,
    institutionId,
    until = Infinity,
  }: { minutes: number; userId?: string | null; institutionId?: string; until?: number },
) {
  const rows = await db
      .select({ id: s.mailboxes.id, institutionId: s.mailboxes.institutionId, address: s.mailboxes.address })
      .from(s.mailboxes)
      .where(due(new Date(Date.now() - minutes * MINUTE), institutionId))
      .orderBy(sql`${s.mailboxes.checkedAt} nulls first`)
      .limit(500),
    done: (Read & { address: string })[] = [];
  let failed = 0;
  for (const m of rows) {
    if (Date.now() > until) break;
    try {
      done.push({
        ...(await readMailbox(db, { institutionId: m.institutionId, userId }, m.id, { until })),
        address: m.address,
      });
    } catch (e) {
      failed++;
      if (!(e instanceof Refused)) console.error(e);
    }
  }
  return { read: done, failed };
}

/* ---- The ones that are connected ---- */
/** Without their passwords, which never leave the server. */
export const mailboxesFor = (db: Db, v: Viewer) =>
  db
    .select({
      id: s.mailboxes.id,
      address: s.mailboxes.address,
      host: s.mailboxes.host,
      folderName: s.mailboxes.folderName,
      senders: s.mailboxes.senders,
      everyone: s.mailboxes.everyone,
      since: s.mailboxes.since,
      taken: s.mailboxes.taken,
      checkedAt: s.mailboxes.checkedAt,
      newAt: s.mailboxes.newAt,
      pausedAt: s.mailboxes.pausedAt,
      trouble: s.mailboxes.trouble,
      troubleAt: s.mailboxes.troubleAt,
      stopped: s.mailboxes.stopped,
      by: s.user.name,
    })
    .from(s.mailboxes)
    .leftJoin(s.user, eq(s.user.id, s.mailboxes.connectedBy))
    .where(and(eq(s.mailboxes.institutionId, v.institutionId), v.role === "lead" ? undefined : sql`false`))
    .orderBy(asc(s.mailboxes.connectedAt));
export type MailboxHere = Awaited<ReturnType<typeof mailboxesFor>>[number];

async function mailboxHere(tx: Db, v: Viewer, id: unknown) {
  assertLead(v);
  if (!isId(id)) throw new NotFound("That mailbox");
  const [m] = await tx
    .select()
    .from(s.mailboxes)
    .where(and(eq(s.mailboxes.id, id), eq(s.mailboxes.institutionId, v.institutionId)));
  if (!m) throw new NotFound("That mailbox");
  return m;
}
/** Stops reading a mailbox for now, or goes on with it. */
export async function pauseMailbox(db: Db, v: Viewer, id: unknown, on: boolean) {
  const address = await together(db, async (tx) => {
    const m = await mailboxHere(tx, v, id);
    await tx
      .update(s.mailboxes)
      .set({ pausedAt: on ? new Date() : null })
      .where(eq(s.mailboxes.id, m.id));
    await record(tx, v, "mailbox", `${on ? "Paused" : "Went on with"} the mailbox ${m.address}`);
    return m.address;
  });
  if (!on) await tellClock(true);
  return address;
}
/** Forgets a mailbox and its password. What was read from it stays, because the figures rest on it. */
export async function disconnectMailbox(db: Db, v: Viewer, id: unknown) {
  return together(db, async (tx) => {
    const m = await mailboxHere(tx, v, id);
    await tx.delete(s.mailboxes).where(eq(s.mailboxes.id, m.id));
    await record(tx, v, "mailbox", `Disconnected the mailbox ${m.address}, and deleted its password`);
    return m.address;
  });
}
