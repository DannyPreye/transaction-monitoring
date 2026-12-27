import { z } from "zod";
import { getDb } from "@/db";
import type { Step } from "@/lib/insight";
import { bankName } from "@/lib/banks";
import { unpack } from "@/lib/stored";
import { ask } from "@/server/ai/ask";
import { shownAnswer, type ShownAnswer } from "@/server/ai/shown";
import { currentViewer } from "@/server/auth";
import { heldFor } from "@/server/records";
import { fromHere, inSteps, refuse } from "@/server/stream";
import { myAlerts, myBooks } from "@/server/view";

const asked = z.object({ question: z.string().max(2000), follow: z.boolean() });
/** Answers a question from what this person may see. */
export async function POST(req: Request) {
  if (!fromHere(req)) return refuse(403, "That request did not come from this site.");
  const v = await currentViewer();
  if (!v) return refuse(401, "You have been signed out. Sign in, then try again.");
  const body = asked.safeParse(await req.json().catch(() => null));
  if (!body.success) return refuse(400, "That request made no sense.");
  const db = await getDb(),
    [books, alerts, held] = await Promise.all([myBooks(v), myAlerts(v), v.role === "lead" ? heldFor(v) : null]),
    waiting = (held?.waiting ?? []).map((e) => {
      const said = unpack(e.parts);
      return {
        reason: e.reason ?? "unclear",
        why: e.why,
        account: said.last4 ? `${said.bank ? bankName(said.bank) : "account"} ending ${said.last4}` : null,
        sent: e.sentAt,
      };
    });
  return inSteps<Step, ShownAnswer>(async (say) =>
    shownAnswer(await ask(db, v, books, waiting, body.data.question, body.data.follow, say), books, alerts),
  );
}
