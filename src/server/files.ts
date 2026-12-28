import "server-only";
import { draw } from "@/lib/paper/draw";
import { fileName, type Report } from "@/lib/report";
import type { Viewer } from "./access";
import { Refused } from "./access";
import { currentViewer } from "./auth";
import { siteUrl } from "./site";

/** A file for one person to save. Nothing on the way may keep a copy. */
export const asFile = (bytes: Uint8Array, type: string, name: string) =>
  new Response(bytes as Uint8Array<ArrayBuffer>, {
    headers: {
      "content-type": type,
      "content-disposition": `attachment; filename="${name}"`,
      "cache-control": "private, no-store",
    },
  });
export const asPdf = async (r: Report) => asFile(await draw(r, siteUrl()), "application/pdf", fileName(r));

/** Makes a file for whoever is signed in. What they may not see does not exist for them. */
export async function toSave(make: (v: Viewer) => Promise<Response>) {
  const v = await currentViewer();
  if (!v) return new Response("Sign in first.", { status: 401 });
  try {
    return await make(v);
  } catch (e) {
    if (e instanceof Refused) return new Response(e.message, { status: 404 });
    throw e;
  }
}
