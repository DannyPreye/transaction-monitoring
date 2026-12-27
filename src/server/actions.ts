"use server";
import { isAPIError } from "better-auth/api";
import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect, RedirectType } from "next/navigation";
import { ZodError } from "zod";
import { getDb, type Db } from "@/db";
import { seeThrough } from "@/lib/cloudflare";
import { BadFile } from "@/lib/mail";
import { limitsFrom } from "@/lib/limits";
import { insidePath } from "@/lib/paths";
import { count } from "@/lib/money";
import { openAll } from "@/lib/upload";
import { assertLead, Refused, type Viewer } from "./access";
import { addNote, moveAlerts, setLimits, toggleAction } from "./alerts";
import { auth, requireViewer, WORKSPACE } from "./auth";
import type { FormState } from "./form-state";
import { addAccount, completeHeld, dismissHeld, replaceWithHeld, undoSettled } from "./held";
import { importMail } from "./importing";
import { restartPractice } from "./seed";
import { keepList, missingFrom, nested, setUp } from "./setup";
import { limitUse, startAttempt } from "./signin";
import { siteUrl } from "./site";
import { deleteWorkspace, makeWorkspace } from "./workspaces";

type Outcome = { /** What to say. */ done?: string; /** Where to go next. */ to?: string };

/** Each problem goes beside its own field, and one line says how many there are. */
function marked(e: ZodError): FormState {
  const fields = Object.fromEntries(e.issues.map((i) => [i.path.join("."), i.message]).reverse()),
    n = Object.keys(fields).length;
  return { error: `Check the ${n === 1 ? "answer" : `${n} answers`} marked in red.`, fields, n: Date.now() };
}
/** Checks who it is, runs, and turns expected problems into words. Unexpected ones are logged, never shown. */
const act = (run: (db: Db, v: Viewer) => Promise<Outcome>) => seeThrough(outcomeOf(run));
async function outcomeOf(run: (db: Db, v: Viewer) => Promise<Outcome>): Promise<FormState> {
  const v = await requireViewer();
  let out: Outcome;
  try {
    out = await run(await getDb(), v);
  } catch (e) {
    if (e instanceof ZodError) return marked(e);
    if (e instanceof Refused || e instanceof BadFile) return { error: e.message, n: Date.now() };
    console.error(e);
    return { error: "That did not work, and nothing was changed. Please try again.", n: Date.now() };
  }
  revalidatePath("/", "layout");
  if (out.to) redirect(out.to);
  return { done: out.done ?? "Saved.", n: Date.now() };
}
const plain = (f: FormData) =>
  Object.fromEntries([...f.entries()].filter(([k, v]) => typeof v === "string" && !k.startsWith("$")));
const text = (f: FormData, k: string) => String(f.get(k) ?? "");

/* ---- Signing in ---- */
export async function signIn(_: FormState, f: FormData): Promise<FormState> {
  const email = text(f, "email").trim().toLowerCase(),
    h = await headers(),
    address = h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
  try {
    const attempt = await startAttempt(await getDb(), email, address);
    await (await auth()).api.signInEmail({ headers: h, body: { email, password: text(f, "password") } });
    await attempt.succeeded();
  } catch (e) {
    if (e instanceof Refused) return { error: e.message, n: Date.now() };
    if (isAPIError(e)) return { error: "That email and password do not match an account.", n: Date.now() };
    console.error(e);
    return { error: "Sign-in is not working right now. Please try again shortly.", n: Date.now() };
  }
  // Replaces the sign-in page in the browser's history, so Back does not return to it.
  redirect(insidePath(f.get("to")), RedirectType.replace);
}
export async function signOut() {
  await (await auth()).api.signOut({ headers: await headers() });
  (await cookies()).delete(WORKSPACE);
  redirect("/login");
}

/* ---- Importing ---- */
/**
 * A form remembers which workspace it was shown in. If another one was opened since, in another tab, what was sent
 * would land in the wrong books.
 */
function sameWorkspace(v: Viewer, f: FormData) {
  const from = f.get("workspace");
  if (from && from !== v.institutionId)
    throw new Refused(
      `Another workspace, ${v.institution}, is open now, so nothing was changed. Reload this page first.`,
    );
}
export async function importEmails(_: FormState, f: FormData) {
  return act(async (db, v) => {
    assertLead(v);
    sameWorkspace(v, f);
    const files = f.getAll("file").filter((x): x is File => x instanceof File && x.size > 0);
    if (!files.length) throw new Refused("Choose a file first.");
    await limitUse(db, "import", v.userId, 60);
    const { mail, listed } = await openAll(
      await Promise.all(files.map(async (x) => ({ name: x.name, bytes: new Uint8Array(await x.arrayBuffer()) }))),
    );
    await keepList(db, v, listed);
    const done = [];
    for (const m of mail) done.push(await importMail(db, v, m));
    const recorded = done.reduce((a, d) => a + d.counts.posted + d.counts.failed, 0),
      // The supplied ZIP has the same emails twice, in two formats. The result to show is the one with news in it.
      news = done.filter((d) => d.counts.repeat < d.total);
    if (!recorded && (await missingFrom(db, v)).accounts.length) return { to: "/setup" };
    if (!done.length)
      return { done: `That list has ${count(listed.length, "account")}, and they are all here already.` };
    if (news.length < 2) return { to: `/import/${(news[0] ?? done[0]).importId}` };
    return { done: `${count(done.length, "file")} imported, ${count(recorded, "new transaction")}.` };
  });
}
/** Adds the companies and accounts that a file mentions, all at once. */
export async function setUpAccounts(_: FormState, f: FormData) {
  return act(async (db, v) => {
    sameWorkspace(v, f);
    await setUp(db, v, nested(plain(f)));
    return { to: "/" };
  });
}

/* ---- Workspaces ---- */
/** Opens a workspace. Whether this person may is decided on every request, in `viewerIn`, and not here. */
async function remember(id: string) {
  (await cookies()).set(WORKSPACE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && !/^http:/.test(siteUrl() ?? ""),
    path: "/",
    maxAge: 90 * 24 * 60 * 60,
  });
}
export async function openWorkspace(id: string) {
  return act(async () => {
    await remember(id);
    return { to: "/" };
  });
}
export async function newWorkspace(_: FormState, f: FormData) {
  return act(async (db, v) => {
    await limitUse(db, "workspace", v.userId, 30);
    await remember(await makeWorkspace(db, v, plain(f)));
    return { to: "/import" };
  });
}
export async function removeWorkspace(id: string) {
  return act(async (db, v) => {
    await deleteWorkspace(db, v, id);
    (await cookies()).delete(WORKSPACE);
    return { to: "/" };
  });
}
export async function startPracticeAgain(id: string) {
  return act(async (db, v) => {
    if (id !== v.institutionId) throw new Refused("Another workspace is open now. Reload this page first.");
    await restartPractice(db, v);
    return { done: "The practice workspace is empty again." };
  });
}

/* ---- Emails that wait for a person ---- */
export async function fillInHeld(id: string, _: FormState, f: FormData) {
  return act(async (db, v) => {
    const { transactionId } = await completeHeld(db, v, id, plain(f));
    return { to: `/transactions/${transactionId}` };
  });
}
export async function setHeldAside(id: string, _: FormState, f: FormData) {
  return act(async (db, v) => {
    await dismissHeld(db, v, id, plain(f));
    return { to: "/held" };
  });
}
export async function replaceWithThis(id: string, _: FormState, f: FormData) {
  return act(async (db, v) => {
    const { transactionId } = await replaceWithHeld(db, v, id, plain(f));
    return { to: transactionId ? `/transactions/${transactionId}` : `/emails/${id}` };
  });
}
export async function undoHeld(id: string) {
  return act(async (db, v) => {
    await undoSettled(db, v, id);
    return { done: "Undone. The email is waiting again." };
  });
}

/* ---- Companies, accounts and limits ---- */
export async function saveAccount(back: string | null, _: FormState, f: FormData) {
  return act(async (db, v) => {
    sameWorkspace(v, f);
    const { companyId, company, read } = await addAccount(db, v, plain(f));
    return back === "company"
      ? { to: `/companies/${companyId}` }
      : { done: `Account added to ${company}.${read ? ` ${count(read, "waiting email")} read again.` : ""}` };
  });
}
export async function saveLimits(companyId: string, _: FormState, f: FormData) {
  return act(async (db, v) => {
    const { changed, alerts } = await setLimits(db, v, companyId, limitsFrom(plain(f)));
    return {
      done: changed
        ? `Limits saved. ${count(alerts, "alert applies", "alerts apply")} now.`
        : "Nothing was different, so nothing changed.",
    };
  });
}

/* ---- Alerts, notes and planned actions ---- */
export async function changeAlerts(ids: string[], _: FormState, f: FormData) {
  return act(async (db, v) => {
    const n = await moveAlerts(db, v, ids, { status: text(f, "status"), note: text(f, "note") });
    const said = { open: "opened again", looking: "marked as being looked at", resolved: "resolved" }[
      text(f, "status")
    ];
    return { done: `${n === 1 ? "Alert" : count(n, "alert")} ${said}.` };
  });
}
export async function saveNote(on: { companyId?: string; alertId?: string }, _: FormState, f: FormData) {
  return act(async (db, v) => {
    await addNote(db, v, on, plain(f));
    return { done: text(f, "kind") === "action" ? "Action planned." : "Note saved." };
  });
}
export async function tickAction(id: string) {
  return act(async (db, v) => ({
    done: (await toggleAction(db, v, id)) ? "Marked as done." : "Put back on the list.",
  }));
}
