import { extractText, getDocumentProxy } from "unpdf";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { checkClaim } from "@/lib/ai-check";
import { companyFacts, namesFor, portfolioFacts, togetherFacts } from "@/lib/facts";
import { figuresIn } from "@/lib/figures";
import type { Entry } from "@/lib/ledger";
import { byDay } from "@/lib/ledger";
import { limitsSchema } from "@/lib/limits";
import { draw } from "@/lib/paper/draw";
import { plainWords } from "@/lib/plain-report";
import { compose, fileName, period, type Block, type Given, type Report } from "@/lib/report";
import type { Viewer } from "@/server/access";
import { removeCompany } from "@/server/accounts";
import { addNote } from "@/server/alerts";
import { AiDown, spent } from "@/server/ai/openrouter";
import { booksFor, type CompanyBooks } from "@/server/books";
import { importFile } from "@/server/importing";
import { earlierReports, reportOn, savedReport, writeReport } from "@/server/reports";
import { fakeAi } from "./fake-ai";
import { file, hasDataset, MBOX, world } from "./world";

const HOME = "https://app.example";
type Table = Extract<Block, { is: "table" }>;
const tables = (r: Report) => r.sections.flatMap((x) => x.blocks).filter((b): b is Table => b.is === "table"),
  /** A table as plain words, by its title. */
  rows = (r: Report, title: string) => {
    const t = tables(r).find((t) => t.title === title)!;
    return [...t.rows, ...(t.total ? [t.total] : [])].map((row) =>
      row.map((c) => (typeof c === "string" ? c : c.text)),
    );
  };
/** Everything a program can read from a PDF. */
async function opened(r: Report) {
  const bytes = await draw(r, HOME),
    pdf = await getDocumentProxy(new Uint8Array(bytes)),
    { text } = await extractText(pdf),
    pages = text.map((t) => t.replace(/\s+/g, " ")),
    links = (
      await Promise.all(
        pages.map(
          async (_, i) => (await (await pdf.getPage(i + 1)).getAnnotations()) as { url?: string; dest?: unknown }[],
        ),
      )
    ).flat(),
    meta = (await pdf.getMetadata()) as { info: Record<string, unknown> };
  return { bytes, pdf, pages, all: pages.join(" "), links, info: meta.info };
}

/** A made-up company with any number of transactions, to try the edges with. */
function madeUp(
  name: string,
  amounts: [day: string, kind: "credit" | "debit", naira: number, about: string][],
  floor = 0,
) {
  let total = 1_000_000_00;
  const entries = amounts.map(([day, kind, naira, about], i): Entry => {
      total += (kind === "credit" ? 1 : -1) * naira * 100;
      return {
        id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
        accountId: "a",
        reference: `REF${i + 1}`,
        kind,
        amount: naira * 100,
        at: new Date(`${day}T10:${String(i % 60).padStart(2, "0")}:00Z`),
        about,
        party: null,
        reported: null,
        estimate: total,
        total,
      };
    }),
    openedOn = amounts[0][0];
  return {
    id: "c1",
    name,
    accounts: [{ id: "a", bank: "First Bank", last4: "0001", opening: 1_000_000_00, openedOn }],
    limits: limitsSchema.parse({ floor: floor * 100, large: 0 }),
    opening: 1_000_000_00,
    openedOn,
    entries,
    days: byDay(1_000_000_00, openedOn, entries),
    refused: [],
  } as unknown as CompanyBooks;
}
const report = (books: CompanyBooks[], more: Partial<Given> = {}) => {
  const names = namesFor(books);
  return compose({
    institution: "A lender",
    by: "Someone",
    at: new Date("2026-12-31T12:00:00Z"),
    books,
    alerts: [],
    notes: new Map(),
    names,
    words: plainWords(books, names),
    model: null,
    ...more,
  });
};

describe("a report on any company", () => {
  it("writes the days it covers in full", () => {
    expect(period("2026-12-21", "2026-12-31")).toBe("21 to 31 December 2026");
    expect(period("2026-11-30", "2026-12-31")).toBe("30 November to 31 December 2026");
    expect(period("2026-12-30", "2027-01-02")).toBe("30 December 2026 to 2 January 2027");
    expect(period("2026-12-31", "2026-12-31")).toBe("31 December 2026");
  });
  it("gives the file a name that every computer accepts", () => {
    expect(fileName({ title: "Ọlá & Sons / Nig. Ltd", to: "2026-12-31" })).toBe(
      "ola-sons-nig-ltd-report-2026-12-31.pdf",
    );
    expect(fileName({ title: "東京", to: "2026-12-31" })).toBe("portfolio-report-2026-12-31.pdf");
  });
  it("draws names in any alphabet, and one long word, without failing", async () => {
    const r = report([
        madeUp("Ọ̀ṣun Ɓaɗo Ƙaura 東京 😀 Enterprises", [
          ["2026-12-01", "credit", 5000, "x".repeat(400)],
          ["2026-12-02", "debit", 2500.5, "Ṣọlá Ẹ̀gbẹ́ → “quoted” ₦5"],
        ]),
      ]),
      { all, pages } = await opened(r);
    expect(all).toContain("Baɗo".replace("ɗ", "d"));
    expect(all).toContain("Kaura ?? ? Enterprises");
    expect(all).toContain("₦1,002,499.50");
    expect(pages.length).toBeGreaterThan(3);
  });
  it("is honest when there is one transaction and no minimum", async () => {
    const r = report([madeUp("Tiny", [["2026-12-01", "credit", 100, "First money"]])]);
    expect(r.glance.map((g) => g.value)).toEqual([
      "₦1,000,100",
      "₦100",
      "₦0",
      "+₦100",
      "₦1,000,100",
      "Not set",
      "0",
      "None",
    ]);
    expect((await opened(r)).all).toContain("The bank has not printed a balance in any email yet");
  });
  it("stays short for a company with a year of transactions", async () => {
    const day = (i: number) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10),
      many = Array.from({ length: 10_000 }, (_, i): [string, "credit" | "debit", number, string] => [
        day(Math.floor(i / 28)),
        i % 2 ? "debit" : "credit",
        1000 + (i % 90),
        `Payment to partner ${i % 60}`,
      ]),
      r = report([madeUp("Busy", many, 900_000)]),
      { pages, bytes } = await opened(r);
    expect(JSON.stringify(r).length).toBeLessThan(150_000);
    expect(bytes.length).toBeLessThan(300_000);
    expect(pages.length).toBeLessThan(16);
    expect(rows(r, "Cash flow by period").length).toBeLessThanOrEqual(46);
  });
  it("puts the most serious risk first, whatever order the risks were written in", () => {
    const book = madeUp("Any", [["2026-12-01", "credit", 100, "First money"]]),
      risk = (title: string, level: "watch" | "high" | "critical") => ({ title, level, text: "Said.", refs: [] }),
      words = {
        ...plainWords([book], namesFor([book])),
        risks: [risk("A", "watch"), risk("B", "critical"), risk("C", "high"), risk("D", "critical")],
      },
      [found] = report([book], { words }).sections.find((x) => x.title === "Risk assessment")!.blocks;
    expect(found.is === "findings" && found.items.map((x) => x.title)).toEqual(["B", "D", "C", "A"]);
  });
  it("never leaves a heading alone at the foot of a page, wherever the pages break", { timeout: 60_000 }, async () => {
    const book = madeUp(
        "Long",
        Array.from({ length: 30 }, (_, i): [string, "credit" | "debit", number, string] => [
          `2026-12-${String(i + 1).padStart(2, "0")}`,
          i % 2 ? "debit" : "credit",
          1000 + i,
          `Payment ${i}`,
        ]),
        900_000,
      ),
      // Every transaction is cited, so the list of them is too long to stay in one piece.
      words = {
        ...plainWords([book], namesFor([book])),
        headline: { text: "Thirty payments.", refs: book.entries.map((e) => e.reference!) },
      };
    // Each observation moves all that follows it down by one line, over a whole page in the end.
    for (let n = 0; n <= 40; n++) {
      const notes = Array.from({ length: n }, (_, i) => ({
          kind: "note" as const,
          body: `Observation ${i}`,
          dueOn: null,
          doneAt: null,
          at: new Date("2026-12-31T10:00:00Z"),
          author: "Someone",
          alertTitle: null,
        })),
        r = report([book], { words, notes: new Map([["c1", notes]]) }),
        { pages } = await opened(r),
        headings = r.sections.flatMap((x) => [
          x.title,
          ...x.blocks.flatMap((b) => (b.is === "heading" ? [b.text] : "title" in b ? [b.title] : [])),
        ]);
      expect(headings).toEqual(expect.arrayContaining(["Transactions cited", "What this report cannot show"]));
      for (const page of pages)
        expect(headings.filter((h) => page.includes(`${h} Long, company monitoring report`))).toEqual([]);
      // The first and the last of the terms are on one page.
      expect(pages.at(-1)).toMatch(/Terms used Estimated balance .+ An alert that nobody has resolved yet/);
    }
  });
});

describe.runIf(hasDataset)("reports on the 200 emails", () => {
  let ai: Awaited<ReturnType<typeof fakeAi>>, db: Db, lead: Viewer, analyst: Viewer, other: Viewer;
  let books: CompanyBooks[], mine: CompanyBooks[];
  const quiet = () => {},
    alpha = () => books.find((b) => b.name === "Alpha Commodities")!,
    horizon = () => books.find((b) => b.name === "Horizon Trading")!;
  beforeAll(async () => {
    ai = await fakeAi();
    ({ db, lead, analyst, other } = (await world()) as unknown as {
      db: Db;
      lead: Viewer;
      analyst: Viewer;
      other: Viewer;
    });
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
    ai.sent.length = 0;
    await db.delete(s.reports);
    await db.delete(s.aiUsage);
    await db.delete(s.attempts);
  });

  describe("without AI", () => {
    it("has the figures of the ledger, in numbered sections, tables and figures", async () => {
      const { id, report: r } = await reportOn(db, lead, books, alpha().id);
      expect(id).toBeNull();
      expect(r.words).toMatchObject({ by: "rules", model: null });
      expect(r.sections.map((x) => `${x.no} ${x.title}`)).toEqual([
        "1 Executive summary",
        "2 Financial position and liquidity",
        "3 Cash flow",
        "4 Where money comes from and where it goes",
        "5 Risk assessment",
        "6 Unusual activity",
        "7 Recommendations",
        "8 Questions for the company",
        "9 Observations and actions on record",
        "10 Basis of this report",
        "A Transactions cited",
        "B Terms used",
      ]);
      expect(tables(r).map((t) => t.no)).toEqual(tables(r).map((_, i) => i + 1));
      expect(r.glance.map((g) => `${g.label}: ${g.value}`)).toEqual([
        "Estimated balance: ₦2,655,000",
        "Total inflows: ₦74,300,000",
        "Total outflows: ₦79,645,000",
        "Net cash flow: −₦5,345,000",
        "Lowest estimated balance: ₦395,000",
        "Days below the minimum: 9 of 11",
        "Outstanding risk alerts: 34",
        "Bank-reported balances: 48 of 48",
      ]);
      expect(rows(r, "How the estimated balance moved").map((x) => x[1])).toEqual([
        "₦8,000,000",
        "+₦74,300,000",
        "−₦79,645,000",
        "₦2,655,000",
      ]);
      expect(rows(r, "Cash flow by day").at(-1)!.slice(0, 4)).toEqual([
        "Total",
        "₦74,300,000",
        "₦79,645,000",
        "−₦5,345,000",
      ]);
      expect(rows(r, "Payments that failed")[0].slice(0, 3)).toEqual(["TXNFAILED", "30 Dec, 17:59", "₦7,500,000"]);
    });
    it("writes only what the records say, about one company and about all of them", () => {
      for (const about of [books, ...books.map((b) => [b])]) {
        const names = namesFor(about),
          { known } = about.length > 1 ? portfolioFacts(about, names) : companyFacts(about[0], names),
          together = figuresIn(togetherFacts(about)),
          w = plainWords(about, names),
          all = [
            w.headline,
            ...w.summary,
            ...w.position,
            ...w.cashFlow,
            ...w.partners,
            ...w.companies.flatMap((c) => c.said),
          ];
        expect(
          all.flatMap((c) =>
            checkClaim(c, { ...known, general: [...known.general, ...together] }, [], true).problems.filter(
              (p) => !p.startsWith("It rests"),
            ),
          ),
        ).toEqual([]);
      }
    });
    it("compares the companies in a report on the portfolio", async () => {
      const { report: r } = await reportOn(db, lead, books, null);
      expect([r.about, r.title]).toEqual(["portfolio", "BAS Finance portfolio"]);
      expect(rows(r, "Where each company stands").map((x) => x.slice(0, 5))).toEqual([
        ["Alpha Commodities", "₦2,655,000", "₦2,000,000", "₦395,000", "9 of 11"],
        ["Horizon Trading", "₦14,880,000", "₦5,000,000", "₦9,280,000", "0 of 11"],
      ]);
      expect(rows(r, "Cash flow by company").at(-1)).toEqual([
        "Total",
        "₦238,600,000",
        "₦244,065,000",
        "−₦5,465,000",
        "182",
      ]);
    });
    it("becomes a PDF with contents, page numbers and links that hold", async () => {
      const { report: r } = await reportOn(db, lead, books, alpha().id),
        { bytes, pages, all, links, info, pdf } = await opened(r);
      expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
      expect(info).toMatchObject({
        Title: "Alpha Commodities: company monitoring report, 21 to 31 December 2026",
        Language: "en-GB",
      });
      pages.forEach((p, i) => expect(p).toContain(`Page ${i + 1} of ${pages.length}`));
      // Each section is on the page that the contents give for it.
      for (const x of r.sections) {
        const on = Number(new RegExp(`${x.no} ${x.title} (\\d+)`).exec(pages[0])![1]);
        expect(pages[on - 1], x.title).toContain(x.title);
      }
      expect((await pdf.getOutline()).map((o) => o.title)).toHaveLength(r.sections.length);
      const out = links.flatMap((l) => (l.url ? [l.url] : []));
      expect(out.length).toBeGreaterThan(20);
      expect(out.every((u) => new RegExp(`^${HOME}/(transactions|alerts)/[0-9a-f-]{36}$`).test(u))).toBe(true);
      for (const said of [
        "₦2,655,000",
        "₦79,645,000",
        "Written by fixed",
        "Table 1",
        "Figure 2",
        "not a bank statement",
      ])
        expect(all.replace("Put together by fixed", "Written by fixed")).toContain(said);
      expect(all).not.toMatch(/undefined|NaN|\[object/);
    });
  });

  describe("with AI", () => {
    const words = (over: object = {}) => ({
        content: JSON.stringify({
          headline: { text: "Alpha holds ₦2,655,000, ₦655,000 above its minimum.", refs: ["TXN091"] },
          summary: [{ text: "Outflows were ₦79,645,000 and inflows ₦74,300,000.", refs: [] }],
          position: [{ text: "The balance fell to ₦395,000 on 26 December.", refs: ["TXN026"] }],
          cashFlow: [{ text: "Net cash flow was −₦5,345,000.", refs: [] }],
          partners: [{ text: "XYZ Suppliers takes 22.3% of outflows.", refs: [] }],
          risks: [
            { title: "A payment failed", text: "It was for ₦7,500,000.", level: "critical", refs: ["TXNFAILED"] },
          ],
          unusual: [{ title: "Money leaves at once", text: "26 payments left within 30 minutes.", refs: ["TXN031"] }],
          actions: [{ title: "Ask about it", text: "Find out what it was for.", when: "today", refs: ["TXNFAILED"] }],
          questions: [{ text: "Which payments are due next?", refs: [] }],
          ...over,
        }),
      }),
      go = () => writeReport(db, lead, books, alpha().id, quiet);

    it("saves the report with who wrote it, and never pays for the same one twice", async () => {
      ai.will(words());
      const id = await go(),
        { report: r, current, id: shown } = await reportOn(db, lead, books, alpha().id);
      expect([shown, current]).toEqual([id, true]);
      expect(r.words).toMatchObject({ by: "ai", model: "claude-sonnet-5.6", checks: { claims: 9, removed: [] } });
      expect(r.headline.text).toBe("Alpha holds ₦2,655,000, ₦655,000 above its minimum.");
      expect(await go()).toBe(id);
      expect(ai.sent).toHaveLength(1);
      expect((await spent(db)).total).toBe(0.001);
      expect(ai.sent[0].messages[1].content).not.toMatch(/Horizon|HB\d{3}/);
      expect((await opened(r)).all).toContain("Written by AI (claude-sonnet-5.6)");
    });
    it("sends back only what failed, and puts the correction in its place", async () => {
      ai.will(words({ cashFlow: [{ text: "Net cash flow was −₦9,999,999.", refs: ["TXN999"] }] }), {
        content: JSON.stringify({
          statements: [{ number: 1, title: "", text: "Net cash flow was −₦5,345,000.", refs: [] }],
        }),
      });
      await go();
      const again = ai.sent[1].messages.at(-1)!.content!;
      expect(again).toContain("1. “Net cash flow was −₦9,999,999.”");
      expect(again).toContain("TXN999 is not in the data. ₦9,999,999 is not in the data.");
      expect(again).not.toContain("2. “");
      const { report: r } = await reportOn(db, lead, books, alpha().id);
      expect(r.words.checks.removed).toEqual([]);
      expect(r.sections[2].blocks[0]).toEqual({
        is: "text",
        said: [{ text: "Net cash flow was −₦5,345,000.", refs: [] }],
      });
    });
    it("takes out what is still wrong, counts it, and keeps the rest when the second request fails", async () => {
      const wrong = { title: "Made up", text: "It paid ₦123,456,789.", refs: ["TXN026"] };
      ai.will(words({ unusual: [wrong] }), { status: 500 }, { status: 500 });
      await go();
      const { report: r } = await reportOn(db, lead, books, alpha().id);
      expect(r.words.checks.removed).toEqual(["Made up. It paid ₦123,456,789."]);
      expect(JSON.stringify(r.sections)).not.toContain("123,456,789");
      expect(JSON.stringify(r.sections)).toContain("1 statement did not match and was taken out");
    });
    it("uses the same words again when only an observation is new, and keeps the earlier report as it was", async () => {
      ai.will(words());
      const first = await go();
      await addNote(db, lead, { companyId: alpha().id }, { body: "Spoke to the finance manager." });
      expect((await reportOn(db, lead, books, alpha().id)).current).toBe(false);
      const second = await go();
      expect(second).not.toBe(first);
      expect(ai.sent).toHaveLength(1);
      expect(JSON.stringify(await savedReport(db, lead, books, second))).toContain("Spoke to the finance manager.");
      expect(JSON.stringify(await savedReport(db, lead, books, first))).not.toContain("Spoke to the finance manager.");
      expect((await earlierReports(db, lead, books, alpha().id)).map((x) => x.id)).toEqual([second, first]);
      await db.delete(s.notes);
    });
    it("counts as out of date once the figures change", async () => {
      ai.will(words());
      await go();
      const changed = books.map((b) => ({ ...b, limits: { ...b.limits, floor: 1_000_000_00 } }));
      expect((await reportOn(db, lead, changed, alpha().id)).current).toBe(false);
    });
    it("says why when AI cannot be reached, and saves nothing", async () => {
      ai.will({ status: 402 });
      await expect(go()).rejects.toSatisfy((e) => e instanceof AiDown && e.why === "spent");
      expect(await db.select().from(s.reports)).toEqual([]);
      expect((await reportOn(db, lead, books, alpha().id)).report.words.by).toBe("rules");
    });
    it("shows nobody a report about a company that is not theirs", async () => {
      const nothing = { summary: [], position: [], cashFlow: [], partners: [], risks: [], unusual: [], actions: [] };
      ai.will(
        words(),
        words({ ...nothing, headline: { text: "Horizon holds ₦14,880,000.", refs: ["HB091"] } }),
        words(),
      );
      const ofAlpha = await go(),
        ofHorizon = await writeReport(db, lead, books, horizon().id, quiet),
        ofAll = await writeReport(db, lead, books, null, quiet);
      expect((await savedReport(db, analyst, mine, ofAlpha)).title).toBe("Alpha Commodities");
      for (const id of [ofHorizon, ofAll, "x", "00000000-0000-4000-8000-000000000000"])
        await expect(savedReport(db, analyst, mine, id)).rejects.toThrow("does not exist");
      await expect(savedReport(db, other, await booksFor(db, other), ofAlpha)).rejects.toThrow("does not exist");
      await expect(writeReport(db, analyst, mine, horizon().id, quiet)).rejects.toThrow("does not exist");
      await expect(reportOn(db, analyst, mine, horizon().id)).rejects.toThrow("does not exist");
      // For someone with one company, "everything" is that company.
      expect((await reportOn(db, analyst, mine, null)).report.title).toBe("Alpha Commodities");
    });
    it("forgets every report about a company that is removed", async () => {
      ai.will(words(), words());
      await go();
      await writeReport(db, lead, books, null, quiet);
      await removeCompany(db, lead, horizon().id);
      const left = await db.select().from(s.reports);
      expect(left.map((x) => x.content.title)).toEqual(["Alpha Commodities"]);
    });
  });
});
