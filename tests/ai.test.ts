import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import type { Draft } from "@/lib/ai-check";
import type { Viewer } from "@/server/access";
import { ask, checkAnswer, earlier, statements, type Asked } from "@/server/ai/ask";
import { savedInsight, writeInsight } from "@/server/ai/insight";
import { lookups } from "@/server/ai/lookups";
import { AiDown, spent } from "@/server/ai/openrouter";
import { booksFor, type CompanyBooks } from "@/server/books";
import { importFile } from "@/server/importing";
import { fakeAi } from "./fake-ai";
import { file, hasDataset, MBOX, world } from "./world";

const summary = (over: Partial<Draft> = {}): { content: string } => ({
  content: JSON.stringify({
    headline: { text: "Alpha holds ₦2,655,000, ₦655,000 above its minimum.", refs: ["TXN091"] },
    summary: [{ text: "Cash fell to ₦395,000 on 26 December.", refs: ["TXN026"] }],
    unusual: [
      { title: "Money goes straight out", text: "26 payments in left again within 30 minutes.", refs: ["TXN031"] },
    ],
    risks: [
      { title: "A payment was refused", text: "The bank refused ₦7,500,000.", level: "critical", refs: ["TXNFAILED"] },
    ],
    trend: [{ text: "Cash fell to ₦395,000 at its lowest.", refs: ["TXN026"] }],
    actions: [{ title: "Ask about the refused payment", text: "Find out what it was for.", refs: ["TXNFAILED"] }],
    ...over,
  } satisfies Draft),
});
const quiet = () => {};

describe.runIf(hasDataset)("AI, with a stand-in for the service", () => {
  let ai: Awaited<ReturnType<typeof fakeAi>>,
    db: Db,
    lead: Viewer,
    analyst: Viewer,
    books: CompanyBooks[],
    mine: CompanyBooks[];
  beforeAll(async () => {
    ai = await fakeAi();
    ({ db, lead, analyst } = (await world()) as unknown as { db: Db; lead: Viewer; analyst: Viewer });
    await importFile(db, lead, "all.mbox", file(MBOX));
    [books, mine] = [await booksFor(db, lead), await booksFor(db, analyst)];
    vi.stubEnv("OPENROUTER_URL", ai.url);
    vi.spyOn(console, "error").mockImplementation(quiet);
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await ai.stop();
  });
  beforeEach(async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "test");
    vi.stubEnv("AI_BUDGET_USD", "");
    vi.stubEnv("AI_CAREFUL_USD", "");
    ai.sent.length = 0;
    await db.delete(s.insights);
    await db.delete(s.aiUsage);
    await db.delete(s.questions);
    await db.delete(s.attempts);
  });
  const alpha = () => books[0].id,
    down = (why: string) => (e: unknown) => e instanceof AiDown && e.why === why;

  describe("summaries", () => {
    it("saves one that holds, with what it cost, and never pays for the same figures twice", async () => {
      ai.will(summary());
      await writeInsight(db, lead, books, alpha(), quiet);
      const saved = (await savedInsight(db, lead, books, alpha()))!;
      expect(saved).toMatchObject({ current: true, model: "anthropic/claude-sonnet-5.6" });
      expect(saved.content.checks).toMatchObject({ claims: 6, removed: [] });
      expect(await spent(db)).toEqual({ total: 0.001, day: 0.001, careful: 0.001 });
      await writeInsight(db, lead, books, alpha(), quiet);
      expect(ai.sent).toHaveLength(1);
      // Only this company's figures were sent, between tags made for this one request.
      expect(ai.sent[0].messages[1].content).toMatch(/^<data-[0-9a-f]{12}>\nCOMPANY: Alpha Commodities/);
      expect(ai.sent[0].messages[1].content).not.toMatch(/Horizon|HB\d{3}/);
    });
    it("sends planted mistakes back once, with the reasons", async () => {
      const bad = { text: "Cash is ₦9,999,999.", refs: ["TXN999"] };
      ai.will(summary({ trend: [bad] }), summary());
      await writeInsight(db, lead, books, alpha(), quiet);
      const [, second] = ai.sent;
      expect(second.messages.at(-1)!.content).toContain("TXN999 is not in the data. ₦9,999,999 is not in the data.");
      // Its own words go back exactly as they came, thinking included.
      expect(second.messages.at(-2)).toMatchObject({
        role: "assistant",
        reasoning_details: [{ signature: "signature-1" }],
      });
      expect((await savedInsight(db, lead, books, alpha()))!.content.checks.removed).toEqual([]);
    });
    it("takes out what is still wrong the second time, and says so", async () => {
      const bad = summary({ trend: [{ text: "Cash is ₦9,999,999.", refs: ["TXN026"] }] });
      ai.will(bad, bad);
      await writeInsight(db, lead, books, alpha(), quiet);
      const { content } = (await savedInsight(db, lead, books, alpha()))!;
      expect(content.trend).toEqual([]);
      expect(content.checks.removed).toEqual(["Cash is ₦9,999,999."]);
    });
    it("counts as out of date once the figures behind it change", async () => {
      ai.will(summary());
      await writeInsight(db, lead, books, alpha(), quiet);
      const changed = books.map((b) => ({ ...b, limits: { ...b.limits, floor: 1_000_000_00 } }));
      expect((await savedInsight(db, lead, changed, alpha()))!.current).toBe(false);
    });
    it("gives an analyst their own company only", async () => {
      await expect(writeInsight(db, analyst, mine, books[1].id, quiet)).rejects.toThrow("does not exist");
      await expect(writeInsight(db, analyst, mine, null, quiet)).rejects.toThrow("Choose a company");
      expect(ai.sent).toHaveLength(0);
    });
    it("gives up politely when the answer makes no sense", async () => {
      ai.will({ content: "Sorry" }, { content: "{}" });
      await expect(writeInsight(db, lead, books, alpha(), quiet)).rejects.toSatisfy(down("failed"));
      expect(await savedInsight(db, lead, books, alpha())).toBeNull();
    });
  });

  describe("when the service fails", () => {
    const go = () => writeInsight(db, lead, books, alpha(), quiet);
    it("tries once more when it is busy", async () => {
      ai.will({ status: 429 }, summary());
      await go();
      expect(ai.sent).toHaveLength(2);
      ai.will({ status: 503 }, { status: 503 });
      await db.delete(s.insights);
      await expect(go()).rejects.toSatisfy(down("busy"));
    });
    it("stops at once when there is no credit, no key or no permission", async () => {
      ai.will({ status: 402 });
      await expect(go()).rejects.toSatisfy(down("spent"));
      ai.will({ status: 403 });
      await expect(go()).rejects.toSatisfy(down("off"));
      vi.stubEnv("OPENROUTER_API_KEY", "");
      await expect(go()).rejects.toSatisfy(down("off"));
      expect(ai.sent).toHaveLength(2);
    });
    it("notices an error inside a reply that looks fine, and one that was cut short", async () => {
      ai.will({ code: 502 }, { code: 502 });
      await expect(go()).rejects.toSatisfy(down("busy"));
      ai.will({ ...summary(), finish: "length" });
      await expect(go()).rejects.toSatisfy(down("failed"));
      // Both still cost something, so both are counted.
      expect((await spent(db)).total).toBeCloseTo(0.003);
    });
    it("asks for nothing once the budget is used", async () => {
      vi.stubEnv("AI_BUDGET_USD", "0.5");
      ai.will({ ...summary(), cost: 0.5 });
      await go();
      await db.delete(s.insights);
      await expect(go()).rejects.toSatisfy(down("spent"));
      expect(ai.sent).toHaveLength(1);
    });
    it("moves to the cheaper model when the better one has used its share", async () => {
      vi.stubEnv("AI_CAREFUL_USD", "0.2");
      ai.will({ ...summary(), cost: 0.2 }, summary());
      await go();
      await db.delete(s.insights);
      await go();
      expect(ai.sent.map((r) => r.model)).toEqual(["anthropic/claude-sonnet-5.6", "anthropic/claude-haiku-5.5"]);
    });
  });

  describe("questions", () => {
    const go = (v: Viewer, b: CompanyBooks[], question: string, more: Partial<Asked> = {}) =>
      ask(db, v, b, { question, ...more }, quiet);
    it("looks things up, answers and keeps the links", async () => {
      ai.will(
        { calls: [["find_transactions", { company: "Alpha", type: "debit", text: "XYZ Suppliers" }]] },
        { content: "Alpha paid XYZ Suppliers ₦17,760,000 in 7 payments. The largest is worth a look." },
      );
      const a = await go(lead, books, "How much did Alpha pay XYZ Suppliers?");
      expect(a).toMatchObject({
        removed: 0,
        answer: "Alpha paid XYZ Suppliers ₦17,760,000 in 7 payments. The largest is worth a look.",
      });
      expect(a.steps).toEqual([
        {
          say: "Looked at 7 debits of Alpha Commodities with “XYZ Suppliers”",
          href: `/transactions?company=${alpha()}&type=debit&q=XYZ+Suppliers`,
        },
      ]);
      expect(ai.sent[1].messages.at(-1)!.content).toContain(
        "7 transactions found.\nOutflows: 7 payments, total ₦17,760,000",
      );
      expect((await earlier(db, lead, books))[0].question).toBe("How much did Alpha pay XYZ Suppliers?");
    });
    it("takes out statements the look-ups do not bear out", async () => {
      ai.will(
        { calls: [["balance_at", { company: "Alpha Commodities", when: "2026-12-26 15:05" }]] },
        { content: "Cash was ₦395,000 [TXN026]. It was ₦1 the day before." },
        { content: "Cash was ₦395,000 [TXN026]. It was ₦7 the day before." },
      );
      const a = await go(lead, books, "How low did Alpha go?");
      expect(a).toMatchObject({ answer: "Cash was ₦395,000 [TXN026].", removed: 1, refs: [{ reference: "TXN026" }] });
      expect(ai.sent[2].messages.at(-1)!.content).toContain("₦1 is not in the data.");
    });
    it("shows nothing when not one statement holds", async () => {
      ai.will({ content: "It paid ₦123,456,789." }, { content: "It paid ₦123,456,789." });
      await expect(go(lead, books, "What did Alpha pay?")).rejects.toThrow("did not match the records");
    });
    it("cannot be talked into another company", async () => {
      ai.will(
        {
          calls: [
            ["company_overview", { company: "Horizon Trading" }],
            ["find_transactions", { text: "HB021" }],
          ],
        },
        { content: "I can only see Alpha Commodities." },
      );
      const a = await go(analyst, mine, "What is Horizon's balance?"),
        given = ai.sent[1].messages.filter((m) => m.role === "tool").map((m) => m.content);
      expect(given[0]).toContain("can see no company called “Horizon Trading”. They can see: Alpha Commodities.");
      expect(given[1]).toContain("No transaction fits that.");
      expect(JSON.stringify(ai.sent)).not.toMatch(/HB0\d\d \||5678|14,880,000/);
      expect(ai.sent[0].tools!.map((t) => t.function.name)).not.toContain("notifications_to_review");
      expect(a.removed).toBe(0);
    });
    it("hides an old answer once its company is out of reach", async () => {
      ai.will({ content: "I can help with cash, payments and alerts." });
      await go(lead, books, "Hello there");
      expect(await earlier(db, lead, books)).toHaveLength(1);
      expect(await earlier(db, lead, [books[0]])).toHaveLength(0);
    });
    it("remembers what was just asked when following on", async () => {
      ai.will(
        { calls: [["company_overview", { company: "Alpha" }]] },
        { content: "Its lowest was ₦395,000 [TXN026]." },
        { content: "That was TXN026, at ₦395,000." },
      );
      const first = await go(lead, books, "What was the lowest cash?");
      const a = await go(lead, books, "Which payment caused it?", { follow: [first.id] });
      expect(a.refs).toHaveLength(1);
      // As something to read, never as the AI's own words: it would think that it had answered without looking.
      expect(ai.sent[2].messages.map((m) => m.role)).toEqual(["system", "user"]);
      expect(ai.sent[2].messages[1].content).toMatch(
        /looked up and checked by the app:\n<data-[0-9a-f]{12}>\nQuestion: What was the lowest cash\?\nAnswer: Its lowest was ₦395,000 \[TXN026\]\.\n<\/data-[0-9a-f]{12}>\n\nThe question now:\nWhich payment caused it\?$/,
      );
      // A new conversation knows nothing of it.
      ai.will({ content: "I can help with cash." });
      await go(lead, books, "Which payment caused it?");
      expect(ai.sent[3].messages[1].content).toBe("Which payment caused it?");
    });
    it("asks again when the answer is about itself, and leaves that out if it stays", async () => {
      const aside = "I should correct my last reply. I did not check the other references.";
      ai.will(
        { calls: [["company_overview", { company: "Alpha" }]] },
        { content: `Its lowest was ₦395,000 [TXN026]. ${aside}` },
        { content: "Its lowest was ₦395,000 [TXN026]. This look-up confirms it." },
      );
      const steps: string[] = [],
        a = await ask(db, lead, books, { question: "What was the lowest cash?" }, (x) => steps.push(x.say));
      expect(ai.sent[2].messages.at(-1)!.content).toContain("It is about the answer, not about the companies.");
      // Nothing in it was wrong, so nobody is told that something did not match.
      expect(a).toMatchObject({ answer: "Its lowest was ₦395,000 [TXN026].", removed: 0 });
      expect(steps.at(-1)).toBe("Tidying the answer");
    });
    it("never brings somebody else's conversation into one", async () => {
      ai.will({ content: "I can help with every company." }, { content: "I can help with cash." });
      const theirs = await go(lead, books, "A question of the lead");
      await go(analyst, mine, "And what did they ask?", { follow: [theirs.id] });
      expect(JSON.stringify(ai.sent[1].messages)).not.toContain("A question of the lead");
      expect(await earlier(db, analyst, mine, { ids: [theirs.id] })).toEqual([]);
      expect(await earlier(db, lead, books, { ids: [theirs.id] })).toHaveLength(1);
      expect(await earlier(db, lead, books, { ids: [] })).toEqual([]);
    });
    it("knows which page is open, and says nothing about pages of another company", async () => {
      const alerts = (await db.select().from(s.alerts)).map((a) => ({ ...a, notes: [] })),
        refused = alerts.find((a) => a.title.includes("7,500,000"))!,
        hers = alerts.find((a) => a.companyId === books[1].id)!,
        low = books[0].entries.find((e) => e.reference === "TXN026")!,
        theirs = books[1].entries[0],
        asked = async (v: Viewer, b: CompanyBooks[], page: string) => {
          ai.will({ content: "I can help with cash." });
          const allowed = alerts.filter((a) => b.some((x) => x.id === a.companyId));
          await go(v, b, "What is this about?", { page, alerts: allowed });
          return ai.sent.at(-1)!.messages[0].content!.split("On their screen while they ask:")[1] ?? "";
        };
      expect(await asked(lead, books, `/alerts/${refused.id}`)).toMatch(
        /^\n<data-[0-9a-f]{12}>\nA risk alert of Alpha/,
      );
      expect(await asked(lead, books, `/alerts/${refused.id}`)).toMatch(/Status: Open\.\n.+\nTXNFAILED \| 30 Dec/);
      expect(await asked(lead, books, `/transactions/${low.id}`)).toContain("TXN026 | 26 Dec");
      expect(await asked(lead, books, `/companies/${books[1].id}`)).toContain("The page of Horizon Trading");
      expect(await asked(lead, books, `/transactions?company=${books[0].id}&type=debit`)).toContain(
        "Alpha Commodities",
      );
      for (const nothing of ["/", "/alerts", "/alerts/none", "//elsewhere.example/alerts", "not a page"])
        expect(await asked(lead, books, nothing)).toBe("");
      for (const other of [`/alerts/${hers.id}`, `/transactions/${theirs.id}`, `/companies/${books[1].id}`])
        expect(await asked(analyst, mine, other)).toBe("");
    });
    it("may repeat the figures of the page that is open", async () => {
      const low = books[0].entries.find((e) => e.reference === "TXN026")!;
      ai.will({ content: "This payment left ₦395,000 [TXN026]." });
      const a = await go(lead, books, "What did this payment leave?", { page: `/transactions/${low.id}` });
      expect(a).toMatchObject({ removed: 0, refs: [{ id: low.id }] });
    });
    it("stops after a fixed number of look-ups", async () => {
      ai.will(...Array.from({ length: 9 }, () => ({ calls: [["company_overview", {}]] as [string, object][] })));
      await expect(go(lead, books, "Go round and round")).rejects.toSatisfy(down("failed"));
      expect(ai.sent).toHaveLength(7);
      expect(ai.sent[6].tool_choice).toBe("none");
    });
    it("limits how many one person can ask", async () => {
      for (let i = 0; i < 40; i++) ai.will({ content: "I can help with cash." });
      for (let i = 0; i < 40; i++) await go(lead, books, `Question ${i}`);
      await expect(go(lead, books, "One more")).rejects.toThrow("a lot in a short time");
    });
  });

  describe("look-ups", () => {
    const look = () => lookups(books, []),
      text = (name: string, args: object, l = look()) => l.call(name, JSON.stringify(args)).text;
    it("gives the figures in the answer key", () => {
      expect(text("company_overview", { company: "horizon" })).toContain("Estimated balance now: ₦14,880,000");
      expect(text("company_overview", {})).toMatch(/COMPANY: Alpha Commodities[\s\S]+COMPANY: Horizon Trading/);
      expect(text("balance_at", { company: "Alpha", when: "2026-12-26" })).toContain("₦395,000");
      expect(text("balance_at", { company: "Alpha", when: "2026-12-20" })).toContain("₦8,000,000");
      expect(text("find_transactions", { type: "debit", min_naira: 10_000_001 })).toMatch(/^4 transactions found\./);
      expect(text("find_transactions", { company: "Alpha", from: "2026-12-31", to: "2026-12-27" })).toMatch(
        /^\d+ transactions found/,
      );
    });
    it("finds what was spent on one thing, whatever the bank called it", () => {
      const l = look(),
        fuel = l.call("find_transactions", JSON.stringify({ company: "Alpha", category: "Fuel" }));
      expect(fuel.text).toMatch(/^7 transactions found\.\nOutflows: 7 payments, total ₦9,770,000,/);
      expect(fuel.text).toContain("Diesel purchase");
      expect(fuel.step).toMatchObject({ say: "Looked at 7 transactions of Alpha Commodities in “Fuel”" });
      expect(fuel.step?.href).toMatch(/^\/transactions\?company=[^&]+&category=fuel$/);
      expect(text("company_overview", { company: "Alpha" })).toContain("Storage | ₦19,490,000 | 24.5% | 7 payments");
    });
    it("does sums only with figures it gave out", () => {
      const l = look();
      expect(text("work_out", { what: "difference", amounts: ["₦74,300,000", "₦79,645,000"] }, l)).toContain(
        "did not come from a look-up",
      );
      l.call("company_overview", JSON.stringify({ company: "Alpha" }));
      expect(text("work_out", { what: "difference", amounts: ["₦74,300,000", "₦79,645,000"] }, l)).toContain(
        "−₦5,345,000",
      );
      expect(text("work_out", { what: "share", amounts: ["₦17,760,000", "₦79,645,000"] }, l)).toContain("22.3%");
      expect(text("work_out", { what: "sum", amounts: ["₦74,300,000", "₦1"] }, l)).toContain(
        "₦1 did not come from a look-up",
      );
    });
    it("says what was done about the alerts", async () => {
      const rows = await db.select().from(s.alerts),
        first = rows.find((a) => a.title.includes("7,500,000"))!,
        handled = rows.map((a) => ({
          ...a,
          status: a === first ? ("resolved" as const) : a.status,
          notes: a === first ? [{ body: "The supplier was paid by card", by: "Amina Yusuf", at: a.startedAt }] : [],
        })),
        say = (args: object, l = lookups(books, [], handled)) => l.call("risk_alerts", JSON.stringify(args));
      const all = say({});
      expect(all.text).toMatch(/^41 risk alerts: 40 open, 0 under review, 1 resolved\.\nThe newest 40 of 41:/);
      const done = say({ company: "Alpha", status: "resolved" });
      expect(done.text).toContain("33 risk alerts: 32 open, 0 under review, 1 resolved.");
      expect(done.text).toMatch(/Noted on .+ by Amina Yusuf: “The supplier was paid by card”/);
      expect(done.text).toContain("Transactions: TXNFAILED");
      expect(done.step).toEqual({ say: "Read 1 resolved risk alert of Alpha Commodities", href: "/alerts" });
      expect(say({ company: "Nobody" }).text).toContain("can see no company called");
      // Someone who sees one company gets that company's alerts, whatever they ask for.
      const theirs = say({}, lookups(mine, [], handled));
      expect(theirs.text).toMatch(/^33 risk alerts/);
      expect(theirs.text).not.toMatch(/Horizon|HB\d{3}/);
    });
    it("survives nonsense", () => {
      expect(look().call("drop_tables", "{}").text).toContain("no look-up called");
      expect(look().call("balance_at", "{oops").text).toContain("could not be read");
      expect(text("balance_at", { company: "Alpha", when: "yesterday" })).toContain("is not a day and time");
      expect(text("find_transactions", { limit: 9000 })).toContain("Check the details");
    });
    it("splits an answer into statements without losing a reference", () => {
      expect(statements("Cash fell. [TXN026] It rose later.\n- One [TXN001]\n- Two")).toEqual([
        ["Cash fell. [TXN026]", "It rose later."],
        ["- One [TXN001]"],
        ["- Two"],
      ]);
      const l = look();
      l.call("company_overview", "{}");
      expect(checkAnswer("Alpha has ₦2,655,000.\n- It has ₦5.\n- Horizon has ₦14.88m.", l)).toMatchObject({
        text: "Alpha has ₦2,655,000.\n- Horizon has ₦14.88m.",
        removed: 1,
      });
    });
  });

  it("leaves no trace of the key in the database", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "a-very-secret-key");
    ai.will(summary());
    await writeInsight(db, lead, books, alpha(), quiet);
    const rows = JSON.stringify([
      await db.select().from(s.insights),
      await db.select().from(s.aiUsage),
      await db.select().from(s.activity).where(eq(s.activity.institutionId, lead.institutionId)),
    ]);
    expect(rows).not.toContain("a-very-secret-key");
  });
});
