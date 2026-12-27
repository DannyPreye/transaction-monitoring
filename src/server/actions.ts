"use server";
import { isAPIError } from "better-auth/api";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect, RedirectType } from "next/navigation";
import { ZodError } from "zod";
import { getDb, type Db } from "@/db";
import { BadFile } from "@/lib/mail";
import { insidePath } from "@/lib/paths";
import { Refused, type Viewer } from "./access";
import { auth, requireViewer } from "./auth";
import { startAttempt } from "./signin";
import type { FormState } from "./form-state";

type Outcome = { done?: string; to?: string };

/** Each problem goes beside its own field, and one line says how many there are. */
function marked(e: ZodError): FormState {
  const fields = Object.fromEntries(e.issues.map((i) => [i.path.join("."), i.message]).reverse()),
    n = Object.keys(fields).length;
  return { error: `Check the ${n === 1 ? "answer" : `${n} answers`} marked in red.`, fields, n: Date.now() };
}
/** Signs in, runs, and turns expected problems into words. Unexpected ones are logged, never shown. */
async function act(run: (db: Db, v: Viewer) => Promise<Outcome>): Promise<FormState> {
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
void act;
void plain;
