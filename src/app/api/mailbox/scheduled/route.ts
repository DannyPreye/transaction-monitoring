import { timingSafeEqual } from "node:crypto";
import { getDb } from "@/db";
import { clockKey } from "@/lib/clock-key";
import { readDue } from "@/server/mailbox";
import { refuse } from "@/server/stream";

/** Reads every connected mailbox. Only the app's own clock may ask for it: see worker.ts. */
export async function POST(req: Request) {
  const secret = process.env.BETTER_AUTH_SECRET,
    said = Buffer.from(req.headers.get("authorization") ?? ""),
    key = Buffer.from(secret ? `Bearer ${await clockKey(secret)}` : "");
  if (!secret || said.length !== key.length || !timingSafeEqual(said, key)) return refuse(404, "Not found.");
  const { read, failed } = await readDue(await getDb(), { minutes: 20, until: Date.now() + 10 * 60_000 });
  return Response.json({ mailboxes: read.length, emails: read.reduce((a, r) => a + r.emails, 0), failed });
}
