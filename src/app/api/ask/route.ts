import { z } from "zod";
import { getDb } from "@/db";
import type { Step } from "@/lib/insight";
import { bankName } from "@/lib/banks";
import { unpack } from "@/lib/stored";
import { ask, earlier } from "@/server/ai/ask";
import { shownAnswer, type ShownAnswer } from "@/server/ai/shown";
import { currentViewer } from "@/server/auth";
import { heldFor, notesOnAlerts } from "@/server/records";
import { fromHere, inSteps, refuse } from "@/server/stream";
import { myAlerts, myBooks } from "@/server/view";

const ids = z.array(z.uuid()).max(30),
  asked = z.object({
    question: z.string().max(2000),
    follow: ids.default([]),
    page: z.string().max(300).optional(),
  });
const signedOut = () => refuse(401, "You have been signed out. Sign in, then try again.");

/** Answers a question from what this person may see. */
export async function POST(req: Request) {
  if (!fromHere(req)) return refuse(403, "That request did not come from this site.");
  const v = await currentViewer();
  if (!v) return signedOut();
  const body = asked.safeParse(await req.json().catch(() => null));
  if (!body.success) return refuse(400, "That request made no sense.");
  const db = await getDb(),
    [books, alerts, held, notes] = await Promise.all([
      myBooks(v),
      myAlerts(v),
      v.role === "lead" ? heldFor(v) : null,
      notesOnAlerts(v),
    ]),
    waiting = (held?.waiting ?? []).map((e) => {
      const said = unpack(e.parts);
      return {
        reason: e.reason ?? "unclear",
        why: e.why,
        account: said.last4 ? `${said.bank ? bankName(said.bank) : "account"} ending ${said.last4}` : null,
        sent: e.sentAt,
      };
    }),
    handled = alerts.map((a) => ({ ...a, notes: notes.filter((n) => n.alertId === a.id) }));
  return inSteps<Step, ShownAnswer>(async (say) =>
    shownAnswer(await ask(db, v, books, { ...body.data, waiting, alerts: handled }, say), books, alerts),
  );
}

/** The answers of one conversation, for when its page was loaded again. Someone else's are never among them. */
export async function GET(req: Request) {
  const v = await currentViewer();
  if (!v) return signedOut();
  const wanted = ids.safeParse(new URL(req.url).searchParams.getAll("id"));
  if (!wanted.success) return refuse(400, "That request made no sense.");
  const [books, alerts] = await Promise.all([myBooks(v), myAlerts(v)]),
    list = await earlier(await getDb(), v, books, { ids: wanted.data, most: 30 });
  return Response.json(
    list.reverse().map((a) => shownAnswer(a, books, alerts)),
    { headers: { "cache-control": "no-store" } },
  );
}
