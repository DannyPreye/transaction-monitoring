"use server";
import { isAPIError } from "better-auth/api";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect, RedirectType } from "next/navigation";
import { ZodError } from "zod";
import { getDb, type Db } from "@/db";
import { seeThrough } from "@/lib/cloudflare";
import { BadFile } from "@/lib/mail";
import { limitsFrom } from "@/lib/limits";
import { insidePath } from "@/lib/paths";
import { count } from "@/lib/money";
import { Refused, type Viewer } from "./access";
import { addNote, moveAlerts, setLimits, toggleAction } from "./alerts";
import { auth, requireViewer } from "./auth";
import type { FormState } from "./form-state";
import { addAccount, completeHeld, dismissHeld, replaceWithHeld, undoSettled } from "./held";
import { importFile } from "./importing";
import { restartPractice } from "./seed";
import { limitUse, startAttempt } from "./signin";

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
  redirect("/login");
}

/* ---- Importing ---- */
export async function importEmails(_: FormState, f: FormData) {
  return act(async (db, v) => {
    const files = f.getAll("file").filter((x): x is File => x instanceof File && x.size > 0);
    if (!files.length) throw new Refused("Choose a file first.");
    await limitUse(db, "import", v.userId, 60);
    const done = [];
    for (const file of files) {
      try {
        done.push(await importFile(db, v, file.name, new Uint8Array(await file.arrayBuffer())));
      } catch (e) {
        // With several files, say which one it was, and what already went in.
        if (e instanceof BadFile && files.length > 1)
          throw new Refused(
            `${file.name}: ${e.message}${done.length ? ` The ${count(done.length, "file")} before it went in.` : ""}`,
          );
        throw e;
      }
    }
    if (done.length === 1) return { to: `/import/${done[0].importId}` };
    const all = done.reduce((a, d) => a + d.counts.posted, 0);
    return { done: `${count(done.length, "file")} imported, ${count(all, "new transaction")}.` };
  });
}
export async function startPracticeAgain() {
  return act(async (db, v) => {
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
