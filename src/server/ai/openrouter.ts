import { sql } from "drizzle-orm";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import type { Viewer } from "../access";

/** AI could not answer. The app goes on without it, so the message says what to do instead. */
export class AiDown extends Error {
  constructor(
    readonly why: "off" | "spent" | "busy" | "failed",
    message = {
      off: "AI is not switched on here. The figures, alerts and rules all work without it.",
      spent: "The AI budget for now is used up. The figures, alerts and rules all work without it.",
      busy: "The AI service is busy. Try again in a minute.",
      failed: "The AI service did not give a usable answer. Try again in a minute.",
    }[why],
  ) {
    super(message);
  }
}

export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
export type Message =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[]; reasoning_details?: unknown }
  | { role: "tool"; tool_call_id: string; content: string };
export type Tool = { type: "function"; function: { name: string; description: string; parameters: object } };

const number = (name: string, or: number) => {
  const n = Number(process.env[name]);
  return process.env[name] && Number.isFinite(n) && n >= 0 ? n : or;
};
const MODELS = {
  /** Writes the summaries people read again and again. */
  careful: () => process.env.AI_MODEL_CAREFUL || "anthropic/claude-sonnet-5.6",
  /** Answers questions. */
  quick: () => process.env.AI_MODEL_QUICK || "anthropic/claude-haiku-5.5",
};
export type Kind = keyof typeof MODELS;
/** Dollars for a million tokens in and out. Only used if the service does not say what a request cost. */
const PRICE = { careful: [2, 10], quick: [0.1, 0.5] };

export const aiOn = () => !!process.env.OPENROUTER_API_KEY;
export const budget = () => ({
  /** All of it. */ total: number("AI_BUDGET_USD", 2.5),
  /** In any 24 hours. */ day: number("AI_DAILY_USD", 1),
  /** For the more expensive model, before the cheaper one takes over. */ careful: number("AI_CAREFUL_USD", 2),
});
/** What AI has cost so far, from the price of each request as the service reported it. */
export async function spent(db: Db) {
  const cost = s.aiUsage.microUsd,
    [row] = await db
      .select({
        total: sql<string | null>`sum(${cost})`,
        day: sql<string | null>`sum(${cost}) filter (where ${s.aiUsage.at} > now() - interval '24 hours')`,
        careful: sql<string | null>`sum(${cost}) filter (where ${s.aiUsage.model} like ${`${MODELS.careful()}%`})`,
      })
      .from(s.aiUsage),
    dollars = (micro: string | null) => Number(micro ?? 0) / 1e6;
  return { total: dollars(row.total), day: dollars(row.day), careful: dollars(row.careful) };
}
export type Spending = {
  on: boolean;
  used: Awaited<ReturnType<typeof spent>>;
  may: ReturnType<typeof budget>;
  models: Record<Kind, string>;
};
export const spending = async (db: Db): Promise<Spending> => ({
  on: aiOn(),
  used: await spent(db),
  may: budget(),
  models: { careful: MODELS.careful(), quick: MODELS.quick() },
});
/** Checks there is money left, and says which model to use. */
async function choose(db: Db, kind: Kind) {
  const [used, may] = [await spent(db), budget()];
  if (used.total >= may.total || used.day >= may.day) throw new AiDown("spent");
  const pick: Kind = kind === "careful" && used.careful >= may.careful ? "quick" : kind;
  return { pick, model: MODELS[pick]() };
}

type Reply = {
  error?: { code?: number; message?: string };
  model?: string;
  choices?: {
    finish_reason?: string;
    error?: { code?: number; message?: string };
    message?: {
      content?: string | null;
      tool_calls?: ToolCall[];
      reasoning_details?: unknown;
      refusal?: string | null;
    };
  }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
};
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** Worth a second try: a timeout, too many requests, or a service that is down for a moment. */
const PASSING = new Set([408, 429, 500, 502, 503, 504]);

/**
 * Sends one request, and writes down what it cost whether or not it worked. Prices and limits are checked first. The
 * key also has a hard limit of its own at OpenRouter.
 */
export async function complete(
  db: Db,
  v: Viewer,
  ask: {
    purpose: string;
    kind: Kind;
    messages: Message[];
    maxTokens: number;
    effort: "low" | "medium" | "high";
    tools?: Tool[];
    /** Ends a run of look-ups: the next reply must be the answer. */ finish?: boolean;
    schema?: { name: string; schema: object };
    seconds: number;
  },
) {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new AiDown("off");
  const { pick, model } = await choose(db, ask.kind),
    body = JSON.stringify({
      model,
      messages: ask.messages,
      max_tokens: ask.maxTokens,
      reasoning: { effort: ask.effort },
      // Only providers that can keep to the answer format, and that do not keep what they are sent for training.
      provider: { require_parameters: true, data_collection: "deny" },
      ...(ask.tools && { tools: ask.tools, tool_choice: ask.finish ? "none" : "auto" }),
      ...(ask.schema && {
        response_format: { type: "json_schema", json_schema: { ...ask.schema, strict: true } },
      }),
    });
  for (let attempt = 1; ; attempt++) {
    let reply: Reply = {},
      status = 0,
      pause = 1500;
    try {
      const res = await fetch(`${process.env.OPENROUTER_URL || "https://openrouter.ai/api/v1"}/chat/completions`, {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body,
        signal: AbortSignal.timeout(ask.seconds * 1000),
      });
      status = res.status;
      pause = Math.min(8, Number(res.headers.get("retry-after")) || 1.5) * 1000;
      reply = ((await res.json().catch(() => null)) as Reply | null) ?? {};
    } catch (e) {
      // Too slow or no connection. Trying a slow request again would only double the wait.
      console.error(`AI request failed: ${e instanceof Error ? e.name : "unknown"}`);
      status = e instanceof Error && e.name === "TimeoutError" ? 0 : 503;
    }
    const choice = reply.choices?.[0],
      wrong = reply.error ?? choice?.error,
      code = wrong?.code ?? (status >= 400 ? status : 0),
      ok = !!choice?.message && !code,
      used = reply.usage;
    if (used)
      await db.insert(s.aiUsage).values({
        institutionId: v.institutionId,
        userId: v.userId,
        purpose: ask.purpose,
        model: reply.model ?? model,
        microUsd: Math.ceil(
          used.cost !== undefined
            ? used.cost * 1e6
            : (used.prompt_tokens ?? 0) * PRICE[pick][0] + (used.completion_tokens ?? 0) * PRICE[pick][1],
        ),
        tokensIn: used.prompt_tokens ?? 0,
        tokensOut: used.completion_tokens ?? 0,
        ok,
      });
    if (ok) {
      const m = choice.message!;
      // Cut off by the length limit, or stopped by the service's own rules.
      if (
        ["length", "content_filter", "error"].includes(choice.finish_reason ?? "") ||
        m.refusal ||
        (!m.content?.trim() && !m.tool_calls?.length)
      ) {
        console.error(`AI gave no usable answer: ${m.refusal ? "refused" : choice.finish_reason}`);
        throw new AiDown("failed");
      }
      return {
        model: reply.model ?? model,
        content: m.content ?? "",
        calls: m.tool_calls ?? [],
        /** Goes back unchanged when the conversation goes on. */
        message: {
          role: "assistant",
          content: m.content ?? null,
          ...(m.tool_calls?.length && { tool_calls: m.tool_calls }),
          ...(m.reasoning_details ? { reasoning_details: m.reasoning_details } : {}),
        } satisfies Message,
      };
    }
    // The service's own words go to the log only: they can name the account behind the key.
    if (code) console.error(`AI answered ${code}: ${(wrong?.message ?? "").slice(0, 200)}`);
    if (code === 402) throw new AiDown("spent");
    if (code === 401 || code === 403) throw new AiDown("off");
    if (attempt === 1 && PASSING.has(code)) {
      await wait(pause);
      continue;
    }
    throw new AiDown(PASSING.has(code) ? "busy" : "failed");
  }
}
