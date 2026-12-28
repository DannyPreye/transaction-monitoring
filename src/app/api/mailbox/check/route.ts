import { getDb } from "@/db";
import { readDue } from "@/server/mailbox";
import { tellClock } from "@/server/mailbox/clock";
import { forLead } from "@/server/stream";

/** Reads this portfolio's mailboxes that nobody has read in the last ten minutes. Open pages ask for it. */
export const POST = (req: Request) =>
  forLead(req, async (v) => {
    const { read, failed } = await readDue(await getDb(), {
      minutes: 10,
      institutionId: v.institutionId,
      until: Date.now() + 60_000,
    });
    if (read.length) await tellClock(true);
    return Response.json(
      { emails: read.reduce((a, r) => a + (r.importId ? r.emails : 0), 0), failed },
      { headers: { "cache-control": "no-store" } },
    );
  });
