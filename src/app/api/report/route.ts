import { z } from "zod";
import { getDb } from "@/db";
import { currentViewer } from "@/server/auth";
import { writeReport } from "@/server/reports";
import { fromHere, inSteps, refuse } from "@/server/stream";
import { myBooks } from "@/server/view";

const asked = z.object({ companyId: z.uuid().nullable() });
/** Has AI write a report, says how far it is, and gives back the report's id. */
export async function POST(req: Request) {
  if (!fromHere(req)) return refuse(403, "That request did not come from this site.");
  const v = await currentViewer();
  if (!v) return refuse(401, "You have been signed out. Sign in, then try again.");
  const body = asked.safeParse(await req.json().catch(() => null));
  if (!body.success) return refuse(400, "That request made no sense.");
  const [db, books] = [await getDb(), await myBooks(v)];
  return inSteps<string, string>((say) => writeReport(db, v, books, body.data.companyId, say));
}
