import { getDb } from "@/db";
import type { MailNews, MailStep } from "@/lib/mailbox";
import { Refused } from "@/server/access";
import { connectMailbox, newsOf, readMailbox } from "@/server/mailbox";
import { limitUse } from "@/server/signin";
import { forLead, inSteps } from "@/server/stream";

/** Keeps a mailbox, and reads it for the first time. */
export const POST = (req: Request) =>
  forLead(req, (v, body) =>
    inSteps<MailStep, MailNews>(async (say) => {
      const db = await getDb();
      await limitUse(db, "mailbox look", v.userId, 60);
      const id = await connectMailbox(db, v, body);
      try {
        return await newsOf(db, v, await readMailbox(db, v, id, { say, until: Date.now() + 240_000 }));
      } catch (e) {
        if (!(e instanceof Refused)) throw e;
        // It is connected all the same, and tries again by itself.
        return { to: null, emails: 0, say: `The mailbox is connected, but could not be read yet. ${e.message}` };
      }
    }),
  );
