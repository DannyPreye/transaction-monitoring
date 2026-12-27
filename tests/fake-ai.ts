import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export type Sent = {
  model: string;
  messages: { role: string; content: string | null; tool_call_id?: string }[];
  tools?: { function: { name: string } }[];
  tool_choice?: string;
  response_format?: { type: string };
};
type Say = {
  content?: string;
  calls?: [name: string, args: object][];
  finish?: string;
  status?: number;
  code?: number;
  cost?: number;
};

/** Stands in for the AI service, so tests cost nothing and always get the same answers. Replies are used in turn. */
export async function fakeAi() {
  const queue: Say[] = [],
    sent: Sent[] = [],
    server = createServer((req, res) => {
      let body = "";
      req.on("data", (d) => (body += d));
      req.on("end", () => {
        sent.push(JSON.parse(body));
        const say = queue.shift() ?? { status: 500 },
          reply = say.status
            ? { error: { code: say.status, message: "planned failure" } }
            : {
                model: sent.at(-1)!.model,
                choices: [
                  {
                    finish_reason: say.finish ?? (say.calls ? "tool_calls" : "stop"),
                    ...(say.code && { error: { code: say.code, message: "planned failure" } }),
                    message: {
                      role: "assistant",
                      content: say.content ?? null,
                      ...(say.calls && {
                        tool_calls: say.calls.map(([name, args], i) => ({
                          id: `call-${sent.length}-${i}`,
                          type: "function",
                          function: { name, arguments: JSON.stringify(args) },
                        })),
                      }),
                      reasoning_details: [{ type: "reasoning.text", text: "", signature: `signature-${sent.length}` }],
                    },
                  },
                ],
                usage: { prompt_tokens: 1000, completion_tokens: 100, cost: say.cost ?? 0.001 },
              };
        res.writeHead(say.status ?? 200, { "content-type": "application/json", "retry-after": "0.01" });
        res.end(JSON.stringify(reply));
      });
    });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    /** Every request received, oldest first. */ sent,
    will: (...say: Say[]) => void queue.push(...say),
    stop: () => new Promise((done) => server.close(done)),
  };
}
