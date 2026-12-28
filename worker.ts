/** What runs on Cloudflare: the website, and a clock that has connected mailboxes read when nobody is looking. */
import site from "./.open-next/worker.js";
import { clockKey } from "./src/lib/clock-key";

type Settings = { BETTER_AUTH_SECRET: string; BETTER_AUTH_URL: string };
type Later = { waitUntil(work: Promise<unknown>): void };
const { fetch } = site as { fetch: (req: Request, env: Settings, ctx: Later) => Promise<Response> };

const worker = {
  fetch,
  async scheduled(_: unknown, env: Settings, ctx: Later) {
    const res = await fetch(
      new Request(new URL("/api/mailbox/scheduled", env.BETTER_AUTH_URL), {
        method: "POST",
        headers: { authorization: `Bearer ${await clockKey(env.BETTER_AUTH_SECRET)}` },
      }),
      env,
      ctx,
    );
    const said = await res.text();
    if (!res.ok) throw new Error(`Reading the mailboxes ended with ${res.status}: ${said.slice(0, 200)}`);
    console.log(`Mailboxes: ${said}`);
  },
};
export default worker;
