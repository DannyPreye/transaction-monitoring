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
import { openPasted } from "@/lib/paste";
import { assertLead, Refused, type Viewer } from "./access";
import {
  accountHere,
  addAccount,
  addCompany,
  changeAccount,
  removeAccount,
  removeCompany,
  renameCompany,
} from "./accounts";
import { addNote, moveAlerts, setLimits, toggleAction } from "./alerts";
import { auth, requireViewer, signedIn, WORKSPACE } from "./auth";
import type { FormState } from "./form-state";
import { completeHeld, dismissHeld, replaceWithHeld, undoSettled } from "./held";
import { bankNameInput, nameHere } from "./banks";
import { importMail, linesIn, needsAccounts } from "./importing";
import { addPerson, changePassword, changePerson, givePassword, leaveOthers, setAccess } from "./people";
import { addAddress, changeBank, changePortfolio, removeAddress } from "./settings";
import { isShared } from "./shared";
import { keepList, missingFrom, nested, setUp } from "./setup";
import { disconnectMailbox, pauseMailbox } from "./mailbox";
import { limitUse, startAttempt } from "./signin";
import { siteUrl } from "./site";
import { deleteWorkspace, makeWorkspace } from "./workspaces";

type Outcome = {
  /** What to say. */ done?: string;
  /** Where to go next. */ to?: string;
  handover?: FormState["handover"];
};

/** Each problem goes beside its own field, and one line says how many there are. */
function marked(e: ZodError): FormState {
  const fields = Object.fromEntries(e.issues.map((i) => [i.path.join("."), i.message]).reverse()),
    n = Object.keys(fields).length;
  return { error: `Check the ${n === 1 ? "answer" : `${n} answers`} marked in red.`, fields, n: Date.now() };
}
/** Turns expected problems into words. Unexpected ones are logged, never shown. */
function inWords(e: unknown): FormState {
  if (e instanceof ZodError) return marked(e);
  if (e instanceof Refused || e instanceof BadFile) return { error: e.message, n: Date.now() };
  console.error(e);
  return { error: "That did not work, and nothing was changed. Please try again.", n: Date.now() };
}
/** Checks who it is, runs, and says what came of it. */
const act = (run: (db: Db, v: Viewer) => Promise<Outcome>) => seeThrough(outcomeOf(run));
async function outcomeOf(run: (db: Db, v: Viewer) => Promise<Outcome>): Promise<FormState> {
  const v = await requireViewer();
  let out: Outcome;
  try {
    out = await run(await getDb(), v);
  } catch (e) {
    return inWords(e);
  }
  revalidatePath("/", "layout");
  if (out.to) redirect(out.to);
  return { done: out.done ?? "Saved.", handover: out.handover, n: Date.now() };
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

/* ---- People and passwords ---- */
/** Works for somebody who still has to choose a password as well, and who can do nothing else until then. */
export async function changeMyPassword(_: FormState, f: FormData): Promise<FormState> {
  const me = await signedIn();
  if (!me) redirect("/login?to=/password");
  try {
    const db = await getDb();
    await limitUse(db, "password", me.userId, 10);
    await seeThrough(changePassword(db, me, plain(f)));
  } catch (e) {
    return inWords(e);
  }
  if (me.mustChange) redirect(insidePath(f.get("to")), RedirectType.replace);
  return { done: "Your password is changed, and you are signed out everywhere else.", n: Date.now() };
}
export async function leaveOtherDevices(): Promise<FormState> {
  const me = await signedIn();
  if (!me) redirect("/login?to=/password");
  if (isShared(me.email))
    return { error: "Several people use this login, so this would sign them out.", n: Date.now() };
  const n = await leaveOthers(await getDb(), me.userId, me.sessionId);
  return {
    done: n ? `Signed out in ${count(n, "other place")}.` : "You were not signed in anywhere else.",
    n: Date.now(),
  };
}
/** Adds somebody, or saves a change to somebody who is here. */
export async function savePerson(id: string | null, _: FormState, f: FormData) {
  return act(async (db, v) => {
    const x = { ...plain(f), companies: f.getAll("companies") };
    if (id) return { done: `Saved ${await changePerson(db, v, id, x)}.` };
    await limitUse(db, "person", v.userId, 30);
    const handover = await addPerson(db, v, x);
    return { done: `${handover.name} is added.`, handover };
  });
}
export async function resetPassword(id: string) {
  return act(async (db, v) => {
    await limitUse(db, "person", v.userId, 30);
    const handover = await givePassword(db, v, id);
    return { done: `${handover.name} has a new password.`, handover };
  });
}
export async function turnAccess(id: string, on: boolean) {
  return act(async (db, v) => ({
    done: `${await setAccess(db, v, id, on)} ${on ? "can sign in again" : "is signed out and cannot sign in"}.`,
  }));
}

/* ---- Banks and the portfolio ---- */
const again = (read: number) => (read ? ` ${count(read, "notification")} read again.` : "");
export async function saveBank(bank: string, _: FormState, f: FormData) {
  return act(async (db, v) => {
    const { name, read } = await changeBank(db, v, bank, plain(f));
    return { done: `Saved ${name}.${again(read)}` };
  });
}
export async function saveAddress(_: FormState, f: FormData) {
  return act(async (db, v) => {
    const { name, read } = await addAddress(db, v, plain(f));
    return { done: `Emails from that address now count as ${name}’s.${again(read)}` };
  });
}
export async function stopTrusting(domain: string) {
  return act(async (db, v) => ({ done: `${(await removeAddress(db, v, domain)).domain} is not trusted any more.` }));
}
export async function savePortfolio(_: FormState, f: FormData) {
  return act(async (db, v) => {
    sameWorkspace(v, f);
    const { name, read } = await changePortfolio(db, v, plain(f));
    return { done: `Saved ${name}.${again(read)}` };
  });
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
      `Another portfolio, ${v.institution}, is open now, so nothing was changed. Reload this page first.`,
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
      await accountHere(db, v, text(f, "account")),
    );
    await keepList(db, v, listed);
    const done = [];
    for (const m of mail) done.push(await importMail(db, v, m));
    const recorded = done.reduce((a, d) => a + d.counts.posted + d.counts.failed, 0),
      held = done.reduce((a, d) => a + d.counts.held, 0),
      // A ZIP may have the same emails in it twice, in two formats. The result to show is the one with news in it.
      news = done.filter((d) => d.counts.repeat < d.total);
    if (!recorded) {
      const { accounts } = await missingFrom(db, v),
        onList = listed.length > 0 && accounts.some((a) => a.listed),
        ids = done.map((d) => d.importId);
      if (accounts.length && (onList || (await needsAccounts(db, v, ids)))) return { to: "/setup" };
    }
    if (!done.length)
      return { done: `That list has ${count(listed.length, "account")}, and they are all here already.` };
    // On a company's own page, that page fills in and stays open.
    if (news.length < 2 && !(recorded && text(f, "stay"))) return { to: `/import/${(news[0] ?? done[0]).importId}` };
    return { done: `${count(recorded, "new transaction")} recorded.${held ? ` ${held} to review.` : ""}` };
  });
}
/** Reads one notification that somebody pasted, and opens what became of it. */
export async function pasteNotification(_: FormState, f: FormData) {
  return act(async (db, v) => {
    assertLead(v);
    sameWorkspace(v, f);
    await limitUse(db, "import", v.userId, 60);
    const here = await accountHere(db, v, text(f, "account")),
      chosen = text(f, "bank"),
      bank = chosen === "new" ? bankNameInput.safeParse(f.get("bankName")) : null;
    if (bank?.error) throw new ZodError([{ ...bank.error.issues[0], path: ["bankName"] }]);
    const said = text(f, "message"),
      file = await openPasted(said, {
        bank: bank ? await nameHere(db, v.institutionId, bank.data!) : chosen,
        last4: here && here.bank === chosen ? here.last4 : undefined,
      }),
      { importId } = await importMail(db, v, { name: "Pasted notification", size: said.length, file }),
      [line] = await linesIn(db, v, importId);
    if (line.result === "posted") return { to: `/transactions/${line.transactionId}` };
    if (line.result === "held")
      return { to: line.reason === "account" || line.reason === "sender" ? "/setup" : `/emails/${line.emailId}` };
    return {
      done: {
        copy: "That payment is here already, so nothing was counted twice.",
        repeat: "Exactly the same notification is here already, so nothing changed.",
        failed: "The bank says that payment failed, so it changes no balance.",
        notice: "There is no transaction in that message, so nothing was recorded.",
      }[line.result as string],
    };
  });
}
export async function pauseReading(id: string, on: boolean, _: FormState, f: FormData) {
  return act(async (db, v) => {
    sameWorkspace(v, f);
    const address = await pauseMailbox(db, v, id, on);
    return { done: on ? `${address} is paused.` : `${address} is read again.` };
  });
}
export async function disconnect(id: string, _: FormState, f: FormData) {
  return act(async (db, v) => {
    sameWorkspace(v, f);
    return { done: `${await disconnectMailbox(db, v, id)} is disconnected, and its password is deleted.` };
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
    return { to: "/" };
  });
}
export async function removeWorkspace(id: string) {
  return act(async (db, v) => {
    await deleteWorkspace(db, v, id);
    (await cookies()).delete(WORKSPACE);
    return { to: "/" };
  });
}
/* ---- Emails that wait for a person ---- */
export async function fillInHeld(id: string, _: FormState, f: FormData) {
  return act(async (db, v) => {
    const { transactionId } = await completeHeld(db, v, id, plain(f));
    return { to: transactionId ? `/transactions/${transactionId}` : `/emails/${id}` };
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
    return { done: "Undone. The notification is waiting again." };
  });
}

/* ---- Companies, accounts and limits ---- */
export async function saveCompany(_: FormState, f: FormData) {
  return act(async (db, v) => {
    sameWorkspace(v, f);
    const said = plain(f),
      { companyId } = await addCompany(db, v, { ...said, accounts: nested(said).accounts });
    return { to: `/companies/${companyId}` };
  });
}
export async function saveAccount(_: FormState, f: FormData) {
  return act(async (db, v) => {
    sameWorkspace(v, f);
    const { company, read } = await addAccount(db, v, plain(f));
    return { done: `Account added to ${company}.${read ? ` ${count(read, "notification")} read again.` : ""}` };
  });
}
export async function saveCompanyName(id: string, _: FormState, f: FormData) {
  return act(async (db, v) => ({ done: `Saved as ${await renameCompany(db, v, id, plain(f))}.` }));
}
export async function saveAccountStart(id: string, _: FormState, f: FormData) {
  return act(async (db, v) => {
    const { changed, read } = await changeAccount(db, v, id, plain(f));
    return {
      done: changed
        ? `Opening balance saved. Every balance and alert is worked out again.${read ? ` ${count(read, "notification")} read again.` : ""}`
        : "Nothing was different, so nothing changed.",
    };
  });
}
export async function removeOneAccount(id: string) {
  return act(async (db, v) => {
    const a = await removeAccount(db, v, id);
    return { done: `The account ending ${a.last4} is removed.` };
  });
}
export async function removeOneCompany(id: string) {
  return act(async (db, v) => {
    await removeCompany(db, v, id);
    return { to: "/companies" };
  });
}
export async function saveLimits(companyId: string, _: FormState, f: FormData) {
  return act(async (db, v) => {
    const { changed, alerts } = await setLimits(db, v, companyId, limitsFrom(plain(f)));
    return {
      done: changed
        ? `Thresholds saved. ${count(alerts, "alert applies", "alerts apply")} now.`
        : "Nothing was different, so nothing changed.",
    };
  });
}

/* ---- Alerts, notes and planned actions ---- */
export async function changeAlerts(ids: string[], _: FormState, f: FormData) {
  return act(async (db, v) => {
    const n = await moveAlerts(db, v, ids, { status: text(f, "status"), note: text(f, "note") });
    const said = { open: "opened again", looking: "marked as under review", resolved: "resolved" }[text(f, "status")];
    return { done: `${n === 1 ? "Alert" : count(n, "alert")} ${said}.` };
  });
}
export async function saveNote(on: { companyId?: string; alertId?: string }, _: FormState, f: FormData) {
  return act(async (db, v) => {
    await addNote(db, v, on, plain(f));
    return { done: text(f, "kind") === "action" ? "Action recorded." : "Observation saved." };
  });
}
export async function tickAction(id: string) {
  return act(async (db, v) => ({
    done: (await toggleAction(db, v, id)) ? "Marked as done." : "Put back on the list.",
  }));
}
