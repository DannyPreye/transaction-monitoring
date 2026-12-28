import { z } from "zod";
import { getDb } from "@/db";
import type { MailNews, MailStep } from "@/lib/mailbox";
import { newsOf, readMailbox } from "@/server/mailbox";
import { limitUse } from "@/server/signin";
import { forLead, inSteps } from "@/server/stream";

const asked = z.object({ id: z.uuid() });
/** Reads one mailbox now, because somebody asked. */
export const POST = (req: Request) =>
  forLead(req, (v, body) =>
    inSteps<MailStep, MailNews>(async (say) => {
      const { id } = asked.parse(body),
        db = await getDb();
      await limitUse(db, "mailbox look", v.userId, 60);
      return newsOf(db, v, await readMailbox(db, v, id, { say, until: Date.now() + 240_000 }));
    }),
  );
