import { getDb } from "@/db";
import type { Inside, MailStep } from "@/lib/mailbox";
import { lookInside } from "@/server/mailbox";
import { limitUse } from "@/server/signin";
import { forLead, inSteps } from "@/server/stream";

/** Signs in to a mailbox and says what is there. Nothing is opened or kept. */
export const POST = (req: Request) =>
  forLead(req, (v, body) =>
    inSteps<MailStep, Inside>(async (say) => {
      const db = await getDb(),
        again = !!body && typeof body === "object" && "ticket" in body;
      // Fewer tries with a new password, so that nobody can use this to guess one.
      await limitUse(db, again ? "mailbox look" : "mailbox sign-in", v.userId, again ? 60 : 15);
      return lookInside(db, v, body, say);
    }),
  );
