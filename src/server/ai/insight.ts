import { createHash } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { checkInsight, type Draft } from "@/lib/ai-check";
import { companyFacts, namesFor, portfolioFacts } from "@/lib/facts";
import type { Insight } from "@/lib/insight";
import { count } from "@/lib/money";
import { NotFound, Refused, type Viewer } from "../access";
import type { CompanyBooks } from "../books";
import { limitUse } from "../signin";
import { record } from "../store";
import { AiDown, complete, type Message } from "./openrouter";
import { asData, RULES_FOR_AI } from "./words";

/** Raise this when the instructions change, so that old summaries count as out of date. */
const VERSION = 2;
const text = z.string().trim().min(1).max(600),
  title = z.string().trim().min(1).max(120),
  refs = z.array(z.string().trim().max(80)).max(20),
  claim = z.object({ text, refs }),
  finding = claim.extend({ title });
const draft = z.object({
  headline: claim,
  summary: z.array(claim).max(5),
  unusual: z.array(finding).max(6),
  risks: z.array(finding.extend({ level: z.enum(["watch", "high", "critical"]) })).max(6),
  trend: z.array(claim).max(4),
  actions: z.array(finding).max(6),
});

const object = (properties: Record<string, object>) => ({
    type: "object",
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  }),
  words = (description: string) => ({ type: "string", description }),
  list = (description: string, items: object) => ({ type: "array", description, items }),
  cites = list("References of the transactions this rests on, copied from the data, such as TXN026. One to six.", {
    type: "string",
  }),
  said = { text: words("One or two short sentences."), refs: cites },
  titled = { title: words("At most eight words."), ...said };
/** The shape the answer must have. The service enforces it, and it is checked again here. */
const SHAPE = object({
  headline: { ...object(said), description: "The one thing that matters most, in one sentence." },
  summary: list(
    "Two or three statements: where the estimated balance stands against the minimum, and what moved it.",
    object(said),
  ),
  unusual: list("Up to four things that are out of the ordinary, each with what makes it so.", object(titled)),
  risks: list(
    "Up to four risks that are building up, the most serious first.",
    object({
      ...titled,
      level: {
        type: "string",
        enum: ["watch", "high", "critical"],
        description: "critical: act today. high: this week. watch: keep an eye on it.",
      },
    }),
  ),
  trend: list("One to three statements about how cash flow has changed over the days.", object(said)),
  actions: list(
    "Two to four things the lender's team should do next, each clear enough to start today.",
    object(titled),
  ),
});

const TASK = {
  company: `Write a summary of this company for the person at the lender who watches it. Say what the figures mean for whether the company can pay its way, not only what they are. Look for patterns that link several transactions, such as money that leaves soon after it arrives, or a counterparty whose payments come just before the balance runs low.`,
  portfolio: `Write a summary of the whole portfolio for the person at the lender who watches it. Compare the companies, say which one needs attention first and why, and name each company you write about.`,
};

/** What a summary is about: one company, or for a lead every company together. */
export function subject(v: Viewer, books: CompanyBooks[], companyId: string | null) {
  if (!companyId && v.role !== "lead") throw new Refused("Choose a company.");
  const about = companyId ? books.filter((b) => b.id === companyId) : books;
  if (!about.length) throw new NotFound("That company");
  if (!about.some((b) => b.entries.length)) throw new Refused("There are no transactions to write about yet.");
  const names = namesFor(about),
    facts = companyId ? companyFacts(about[0], names) : portfolioFacts(about, names);
  return {
    about,
    names,
    ...facts,
    hash: createHash("sha256").update(`${VERSION}\n${facts.text}`).digest("hex"),
  };
}

export type SavedInsight = {
  content: Insight;
  model: string;
  at: Date;
  /** The figures have not changed since. */ current: boolean;
};
/** The newest saved summary, if there is one. */
export async function savedInsight(
  db: Db,
  v: Viewer,
  books: CompanyBooks[],
  companyId: string | null,
): Promise<SavedInsight | null> {
  const { hash } = subject(v, books, companyId),
    [row] = await db
      .select()
      .from(s.insights)
      .where(
        and(
          eq(s.insights.institutionId, v.institutionId),
          companyId ? eq(s.insights.companyId, companyId) : isNull(s.insights.companyId),
        ),
      )
      .orderBy(desc(s.insights.createdAt))
      .limit(1);
  return row ? { content: row.content, model: row.model, at: row.createdAt, current: row.factsHash === hash } : null;
}

function read(answer: string): Draft | null {
  try {
    const found = draft.safeParse(JSON.parse(answer.replace(/^\s*```(?:json)?|```\s*$/g, "")));
    return found.success ? found.data : null;
  } catch {
    return null;
  }
}

/**
 * Has AI write a summary, checks every statement in it against the records, and saves it. What fails goes back once
 * with the reasons. What still fails is taken out and counted. A summary of the same figures is never paid for twice.
 */
export async function writeInsight(
  db: Db,
  v: Viewer,
  books: CompanyBooks[],
  companyId: string | null,
  say: (step: string) => void,
): Promise<void> {
  const about = subject(v, books, companyId),
    had = await savedInsight(db, v, books, companyId);
  if (had?.current) return;
  await limitUse(db, "insight", v.userId, 15, 60);
  say(
    `Reading ${count(
      about.about.reduce((a, b) => a + b.entries.length, 0),
      "transaction",
    )}`,
  );
  const messages: Message[] = [
      { role: "system", content: RULES_FOR_AI },
      { role: "user", content: `${asData(about.text)}\n\n${companyId ? TASK.company : TASK.portfolio}` },
    ],
    write = () =>
      complete(db, v, {
        purpose: companyId ? "company summary" : "portfolio summary",
        kind: "careful",
        messages,
        // Thinking counts towards this too.
        maxTokens: 9000,
        effort: "medium",
        schema: { name: "summary", schema: SHAPE },
        seconds: 120,
      });
  say("Writing the summary");
  let reply = await write(),
    d = read(reply.content),
    checked = d && checkInsight(d, about.known);
  if (!checked || checked.problems.length) {
    say(
      checked ? `Checking every figure: ${count(checked.problems.length, "statement")} to correct` : "Writing it again",
    );
    messages.push(reply.message, {
      role: "user",
      content: checked
        ? `The app checked your answer against the records. These statements failed:\n${checked.problems.map((p) => `- ${p}`).join("\n")}\n\nWrite the whole answer again. Correct those statements using only figures and references that are in the data, or replace them with others that are. Leave the rest as it was.`
        : "That was not in the shape asked for. Write the whole answer again in that shape.",
    });
    try {
      const again = await write(),
        better = read(again.content);
      if (better) {
        const out = checkInsight(better, about.known);
        // Keep whichever of the two has more that is true.
        if (!checked || out.checks.claims >= checked.checks.claims || (!checked.headline && out.headline))
          [reply, d, checked] = [again, better, out];
      }
    } catch (e) {
      // The first answer, without what failed, is still worth having.
      if (!checked || !(e instanceof AiDown)) throw e;
    }
  }
  if (!checked) throw new AiDown("failed");
  // Without a headline that holds, the next best statement takes its place.
  const headline = checked.headline ?? checked.summary.shift() ?? checked.risks[0];
  if (!headline) throw new AiDown("failed");
  say("Every figure checked");
  const { summary, unusual, risks, trend, actions, checks } = checked,
    content: Insight = {
      headline: { text: headline.text, refs: headline.refs },
      summary,
      unusual,
      risks,
      trend,
      actions,
      checks,
    };
  await db.insert(s.insights).values({
    institutionId: v.institutionId,
    companyId,
    content,
    model: reply.model,
    factsHash: about.hash,
    createdBy: v.userId,
  });
  await record(
    db,
    v,
    "ai.summary",
    `Had AI write a summary of ${companyId ? about.about[0].name : "every company"}: ${count(checks.claims, "statement")} checked, ${checks.removed.length} removed`,
    companyId ?? undefined,
  );
}
