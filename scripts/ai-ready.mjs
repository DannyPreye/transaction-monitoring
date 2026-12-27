// Sends each AI model one tiny request, with the same conditions the app sets. Costs a small part of a cent.
const MODELS = {
  "Claude Haiku 5.5, which answers questions": process.env.AI_MODEL_QUICK || "anthropic/claude-haiku-5.5",
  "Claude Sonnet 5.6, which writes summaries": process.env.AI_MODEL_CAREFUL || "anthropic/claude-sonnet-5.6",
};

/** Says for each model whether it answers. Gives back true if both do. */
export async function aiReady(key, url = "https://openrouter.ai/api/v1") {
  const all = await Promise.all(
    Object.entries(MODELS).map(async ([name, model]) => {
      let why = "";
      try {
        const res = await fetch(`${url}/chat/completions`, {
            method: "POST",
            headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
            body: JSON.stringify({
              model,
              max_tokens: 2000,
              reasoning: { effort: "low" },
              provider: { require_parameters: true, data_collection: "deny" },
              response_format: {
                type: "json_schema",
                json_schema: {
                  name: "ready",
                  strict: true,
                  schema: {
                    type: "object",
                    properties: { ready: { type: "boolean" } },
                    required: ["ready"],
                    additionalProperties: false,
                  },
                },
              },
              messages: [
                { role: "system", content: "You are being tested. Answer in the format asked for." },
                { role: "user", content: "Are you ready?" },
              ],
            }),
            signal: AbortSignal.timeout(45_000),
          }),
          reply = await res.json().catch(() => ({})),
          wrong = reply.error ?? reply.choices?.[0]?.error;
        if (wrong || !res.ok) why = `${wrong?.code ?? res.status}: ${String(wrong?.message ?? "no reason given")}`;
        else if (!reply.choices?.[0]?.message?.content) why = "it sent an empty answer";
      } catch (e) {
        why = e?.name === "TimeoutError" ? "it took over 45 seconds" : "no connection";
      }
      console.log(why ? `✗ ${name}, does not answer. ${why.slice(0, 300)}` : `✓ ${name}, answers.`);
      return !why;
    }),
  );
  return all.every(Boolean);
}
