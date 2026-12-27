import { currentViewer } from "@/server/auth";
import { find } from "@/server/find";

/** For the search box. Its own route, so it never waits behind something slower that is being saved. */
export async function GET(req: Request) {
  const v = await currentViewer();
  if (!v) return Response.json({ error: "Sign in first." }, { status: 401 });
  return Response.json(await find(v, new URL(req.url).searchParams.get("q") ?? ""), {
    headers: { "cache-control": "no-store" },
  });
}
