import { z } from "zod";
import type { Db } from "@/db";
import { checkClaim, type Known } from "@/lib/ai-check";
import { oneLine } from "@/lib/facts";
import type { Claim } from "@/lib/insight";
import { count } from "@/lib/money";
import type { Words } from "@/lib/report";
import type { Viewer } from "../access";
import type { CompanyBooks } from "../books";
import { AiDown, complete, type Message } from "./openrouter";
import { asData, RULES_FOR_AI } from "./words";

/** The most companies that a report on the portfolio writes about one by one. The tables have all of them. */
const MOST_COMPANIES = 8;
const refs = z.array(z.string().trim().max(80)).max(20),
  claim = z.object({ text: z.string().trim().min(1).max(1500), refs }),
  finding = claim.extend({ title: z.string().trim().min(1).max(160) }),
  draft = z.object({
    headline: claim,
    summary: z.array(claim).max(5),
    position: z.array(claim).max(5),
    cashFlow: z.array(claim).max(5),
    partners: z.array(claim).max(5),
    companies: z
      .array(z.object({ name: z.string(), said: z.array(claim).max(4) }))
      .max(MOST_COMPANIES)
      .default([]),
    risks: z.array(finding.extend({ level: z.enum(["watch", "high", "critical"]) })).max(8),
    unusual: z.array(finding).max(6),
    actions: z.array(finding.extend({ when: z.enum(["today", "week", "month"]) })).max(8),
    questions: z.array(claim).max(8),
  });
type Draft = z.output<typeof draft>;
const corrected = z.object({
  statements: z.array(z.object({ number: z.number().int(), title: z.string().trim(), text: z.string().trim(), refs })),
});

const object = (properties: Record<string, object>) => ({
    type: "object",
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  }),
  words = (description: string) => ({ type: "string", description }),
  list = (description: string, items: object) => ({ type: "array", description, items }),
  one = (description: string, options: string[]) => ({ type: "string", enum: options, description }),
  cites = list(
    "References of the transactions this rests on, copied exactly from the data, at most six. None when it rests only on totals, thresholds, days or shares.",
    { type: "string" },
  ),
  paragraph = object({ text: words("A paragraph of two to four sentences."), refs: cites }),
  titled = { title: words("At most ten words."), text: words("Two to four sentences."), refs: cites };
/** The shape the answer must have. The service enforces it, and it is checked again here. */
const shape = (names: string[]) =>
  object({
    headline: object({ text: words("The conclusion of the whole report, in one sentence."), refs: cites }),
    summary: list(
      "Executive summary. Two or three paragraphs that a manager can read and nothing else: how things stand, what brought them there, the main risk, and what should happen next.",
      paragraph,
    ),
    position: list(
      names.length
        ? "The companies compared. Two paragraphs: which one needs attention first and why, and how they differ."
        : "Financial position and liquidity. Two paragraphs: where the estimated balance stands against the minimum, how often and how far it fell below it, what room is left, and what the bank-reported balances say about how far to trust the estimate.",
      paragraph,
    ),
    cashFlow: list(
      "Cash flow. Two paragraphs: how inflows and outflows ran over the days, what changed between the first days and the last, and which days made the difference.",
      paragraph,
    ),
    partners: list(
      "Where money comes from and where it goes. One or two paragraphs: what income depends on, what takes most of the money, and what that means.",
      paragraph,
    ),
    ...(names.length && {
      companies: list(
        `Company by company, the one that needs attention first${names.length > MOST_COMPANIES ? `, at most ${MOST_COMPANIES}` : ", every one of them"}. One or two paragraphs on each that say something the comparison does not.`,
        object({ name: one("The company.", names), said: list("The paragraphs.", paragraph) }),
      ),
    }),
    risks: list(
      "Risk assessment. Three to five risks, the most serious first. In each: what was seen, why it matters to a lender, and what would settle it.",
      object({
        ...titled,
        level: one("critical: act today. high: this week. watch: keep an eye on it.", ["watch", "high", "critical"]),
      }),
    ),
    unusual: list(
      "Unusual activity. Up to four things out of the ordinary that are not among the risks.",
      object(titled),
    ),
    actions: list(
      "Recommendations. Three to five things for the lender's team to do, the most urgent first, each clear enough to start on, with the reason.",
      object({ ...titled, when: one("When to do it.", ["today", "week", "month"]) }),
    ),
    questions: list(
      "Three to five questions to put to the management of the company, each one sentence, each something they can answer with a fact or a document.",
      object({ text: words("The question."), refs: cites }),
    ),
  });
const CORRECTED = object({
  statements: list(
    "Every statement that failed, corrected.",
    object({
      number: { type: "integer", description: "Its number in the list." },
      title: words("Its title, or nothing if it had none."),
      text: words("The corrected text."),
      refs: cites,
    }),
  ),
});

const TASK = {
  company:
    "Write the monitoring report on this company. The lender's credit team reads it, and so do managers who have never opened the app. They decide from it what to do about the company.",
  portfolio:
    "Write the monitoring report on the whole portfolio. The lender's credit team reads it, and so do managers who have never opened the app. They decide from it which company to deal with first, and how. Name each company you write about.",
  how: `How to write it
- Write whole paragraphs that hang together: what the figures show, what that means for whether a company can pay its way, and how sure that is.
- The app puts tables and charts beside your words: the balance over time and how it moved, cash flow by day, categories, counterparties, failed payments and every risk alert. Do not read them out. Choose the few figures that carry the point, and say what a reader would not see in a table.
- Look for patterns that link several transactions, such as money that leaves soon after it arrives, a counterparty whose payments come just before the balance runs low, or days that are unlike the others.
- Each part says something new. Only the executive summary may repeat what matters most.
- Be as firm as the figures allow, and no firmer.
- Write a zero in words: “no payments”, not “0 payments”.
- `,
};

/** Goes through every statement in order. What `f` gives nothing back for is left out. */
function each(d: Draft, f: <T extends Claim & { title?: string }>(c: T) => T | null) {
  const list = <T extends Claim & { title?: string }>(some: T[]) => some.flatMap((c) => f(c) ?? []);
  return {
    headline: f(d.headline),
    summary: list(d.summary),
    position: list(d.position),
    cashFlow: list(d.cashFlow),
    partners: list(d.partners),
    companies: d.companies.map((c) => ({ name: c.name, said: list(c.said) })).filter((c) => c.said.length),
    risks: list(d.risks),
    unusual: list(d.unusual),
    actions: list(d.actions),
    questions: list(d.questions),
  };
}
const wholeOf = (c: Claim & { title?: string }) => (c.title ? `${c.title}. ${c.text}` : c.text);
/** Questions need no proof of their own, but a figure or a reference in one must be right. */
function problemsOf(c: Claim & { title?: string }, known: Known, isQuestion: boolean) {
  const done = checkClaim({ text: wholeOf(c), refs: c.refs }, known, [], true);
  return { ...done, problems: isQuestion ? done.problems.filter((p) => !p.startsWith("It rests on")) : done.problems };
}

function read<T>(as: z.ZodType<T>, answer: string): T | null {
  try {
    const found = as.safeParse(JSON.parse(answer.replace(/^\s*```(?:json)?|```\s*$/g, "")));
    return found.success ? found.data : null;
  } catch {
    return null;
  }
}

/**
 * Has AI write the words of a report from finished figures, and checks every statement against the records. The ones
 * that fail go back once, by themselves, with the reasons. What still fails is left out and counted.
 */
export async function aiWords(
  db: Db,
  v: Viewer,
  about: { books: CompanyBooks[]; text: string; known: Known },
  say: (step: string) => void,
): Promise<{ words: Words; model: string }> {
  const several = about.books.length > 1,
    names = several ? about.books.map((b) => oneLine(b.name)) : [],
    messages: Message[] = [
      { role: "system", content: RULES_FOR_AI },
      {
        role: "user",
        content: `${asData(about.text)}\n\n${several ? TASK.portfolio : TASK.company}\n\n${TASK.how}${several ? "900 to 1,300" : "700 to 1,000"} words in all.`,
      },
    ],
    ask = (name: string, schema: object, maxTokens: number) =>
      complete(db, v, {
        purpose: several ? "portfolio report" : "company report",
        kind: "careful",
        messages,
        // Thinking counts towards this too.
        maxTokens,
        effort: "medium",
        schema: { name, schema },
        seconds: 240,
      });
  say("Writing the report");
  let reply = await ask("report", shape(names), 16_000),
    d = read(draft, reply.content);
  if (!d) {
    say("Writing it again");
    messages.push(reply.message, {
      role: "user",
      content: "That was not in the shape asked for. Write the whole report again in that shape.",
    });
    reply = await ask("report", shape(names), 16_000);
    d = read(draft, reply.content);
    if (!d) throw new AiDown("failed");
  }
  const asked = new Set<Claim>(d.questions),
    bad: { claim: Claim & { title?: string }; problems: string[] }[] = [],
    better = new Map<Claim, Claim & { title?: string }>();
  each(d, (c) => {
    const { problems } = problemsOf(c, about.known, asked.has(c));
    if (problems.length) bad.push({ claim: c, problems });
    return c;
  });
  if (bad.length) {
    say(`Checking every figure: ${count(bad.length, "statement")} to correct`);
    messages.push(reply.message, {
      role: "user",
      content: `The app checked your report against the records. These statements failed:\n${bad
        .map(({ claim, problems }, i) => `${i + 1}. “${wholeOf(claim)}”\n   ${problems.join(" ")}`)
        .join(
          "\n",
        )}\n\nCorrect each of them, using only figures and references that are in the data, and keep what it says as close as you can. Give back only these statements.`,
    });
    try {
      const again = await ask("corrections", CORRECTED, 6_000);
      for (const s of read(corrected, again.content)?.statements ?? []) {
        const was = bad[s.number - 1]?.claim;
        if (was && s.text)
          better.set(was, { ...was, ...(was.title && s.title && { title: s.title }), text: s.text, refs: s.refs });
      }
    } catch (e) {
      // The report without what failed is still worth having.
      if (!(e instanceof AiDown)) throw e;
    }
  }
  const checks: Words["checks"] = { claims: 0, figures: 0, references: 0, removed: [] },
    done = each(d, (c) => {
      const now = { ...c, ...better.get(c) },
        { problems, claim, figures } = problemsOf(now, about.known, asked.has(c));
      if (problems.length) {
        checks.removed.push(wholeOf(now));
        return null;
      }
      checks.claims += 1;
      checks.figures += figures;
      checks.references += claim.refs.length;
      return { ...now, refs: claim.refs };
    }),
    // Without a conclusion that holds, the next best statement takes its place.
    headline = done.headline ?? done.summary.shift() ?? done.risks[0];
  if (!headline) throw new AiDown("failed");
  say("Every figure checked");
  return {
    model: reply.model,
    words: {
      ...done,
      headline: { text: headline.text, refs: headline.refs },
      // The names went out on one line each, so they come back as the records have them.
      companies: done.companies.flatMap((c) => {
        const b = about.books.find((b) => oneLine(b.name) === c.name);
        return b ? [{ ...c, name: b.name }] : [];
      }),
      checks,
    },
  };
}
