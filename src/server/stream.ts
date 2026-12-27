import "server-only";
import { seeThrough } from "@/lib/cloudflare";
import { AiDown } from "./ai/openrouter";
import { Refused } from "./access";
import { siteUrl } from "./site";

/** Whether a request comes from this site's own pages. The session cookie alone does not prove that. */
export const fromHere = (req: Request) => req.headers.get("origin") === new URL(siteUrl()).origin;
export const refuse = (status: number, error: string) => Response.json({ error }, { status });

/** Runs something slow and reports each step while it goes, one line of JSON at a time. */
export function inSteps<S, T>(run: (say: (step: S) => void) => Promise<T>) {
  const words = new TextEncoder();
  return new Response(
    new ReadableStream({
      async start(out) {
        const send = (x: object) => {
          try {
            out.enqueue(words.encode(`${JSON.stringify(x)}\n`));
          } catch {
            // The person has left the page. The work still finishes and is saved.
          }
        };
        try {
          send({ done: await seeThrough(run((step) => send({ step }))) });
        } catch (e) {
          const expected = e instanceof Refused || e instanceof AiDown;
          if (!expected) console.error(e);
          send({ error: expected ? e.message : "That did not work. Please try again." });
        }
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
