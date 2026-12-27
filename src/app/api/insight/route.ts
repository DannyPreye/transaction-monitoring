import { z } from "zod";
import { getDb } from "@/db";
import { writeInsight } from "@/server/ai/insight";
import { currentViewer } from "@/server/auth";
import { fromHere, inSteps, refuse } from "@/server/stream";
import { myBooks } from "@/server/view";

const asked = z.object({ companyId: z.uuid().nullable() });
/** Has AI write a summary. The page shows it by loading again, so nothing but the steps is sent back. */
export async function POST(req: Request) {
  if (!fromHere(req)) return refuse(403, "That request did not come from this site.");
  const v = await currentViewer();
  if (!v) return refuse(401, "You have been signed out. Sign in, then try again.");
  const body = asked.safeParse(await req.json().catch(() => null));
  if (!body.success) return refuse(400, "That request made no sense.");
  const [db, books] = [await getDb(), await myBooks(v)];
  return inSteps<string, true>(async (say) => {
    await writeInsight(db, v, books, body.data.companyId, say);
    return true;
  });
}
