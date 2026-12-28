import { getDb } from "@/db";
import { asPdf, toSave } from "@/server/files";
import { savedReport } from "@/server/reports";
import { myBooks } from "@/server/view";

/** A report that AI wrote, as it was written. */
export const GET = (_: Request, { params }: { params: Promise<{ id: string }> }) =>
  toSave(async (v) => asPdf(await savedReport(await getDb(), v, await myBooks(v), (await params).id)));
