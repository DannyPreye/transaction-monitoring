import { getDb } from "@/db";
import { asPdf, toSave } from "@/server/files";
import { reportOn } from "@/server/reports";
import { myBooks } from "@/server/view";

/** The newest report on one company, or on the whole portfolio. Until AI has written one, fixed rules do. */
export const GET = (req: Request) =>
  toSave(async (v) => {
    const company = new URL(req.url).searchParams.get("company");
    return asPdf((await reportOn(await getDb(), v, await myBooks(v), company)).report);
  });
