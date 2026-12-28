import "server-only";
import { ZodError } from "zod";
import { seeThrough } from "@/lib/cloudflare";
import { AiDown } from "./ai/openrouter";
import { Refused, type Viewer } from "./access";
import { currentViewer } from "./auth";
import { siteUrl } from "./site";

/** Whether a request comes from this site's own pages. The session cookie alone does not prove that. */
export const fromHere = (req: Request) => req.headers.get("origin") === new URL(siteUrl()).origin;
export const refuse = (status: number, error: string) => Response.json({ error }, { status });

/** Does something for a lead who asks for it on one of this site's pages, and for nobody else. */
export async function forLead(req: Request, work: (v: Viewer, body: unknown) => Response | Promise<Response>) {
  if (!fromHere(req)) return refuse(403, "That request did not come from this site.");
  const v = await currentViewer();
  if (!v) return refuse(401, "You have been signed out. Sign in, then try again.");
  if (v.role !== "lead") return refuse(403, "Only a monitoring lead can do that.");
  return work(v, await req.json().catch(() => null));
}
/** What went wrong in words for a person, or nothing when it is a fault of ours. */
export const sayWhy = (e: unknown) =>
  e instanceof Refused || e instanceof AiDown ? e.message : e instanceof ZodError ? e.issues[0].message : null;

/** Runs something slow and reports each step while it goes, one line of JSON at a time. */
export function inSteps<S, T>(run: (say: (step: S) => void) => Promise<T>) {
  const words = new TextEncoder();
  return new Response(
    new ReadableStream({
      async start(out) {
        const write = (line: string) => {
            try {
              out.enqueue(words.encode(`${line}\n`));
            } catch {
              // The person has left the page. The work still finishes and is saved.
            }
          },
          send = (x: object) => write(JSON.stringify(x)),
          // An empty line now and then, so no network on the way takes a long silence for a lost connection.
          alive = setInterval(() => write(""), 10_000);
        try {
          send({ done: await seeThrough(run((step) => send({ step }))) });
        } catch (e) {
          const why = sayWhy(e);
          if (!why) console.error(e);
          send({ error: why ?? "That did not work. Please try again." });
        }
        clearInterval(alive);
        try {
          out.close();
        } catch {
          // Already closed from the other side.
        }
      },
    }),
    { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } },
  );
}
