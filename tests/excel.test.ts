import { unzipSync } from "fflate";
import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import type { Filters } from "@/lib/address";
import { categoryOf } from "@/lib/category";
import { transactionsBook } from "@/lib/excel/transactions";
import { letters, serial } from "@/lib/excel/write";
import { filtersOf } from "@/lib/filters";
import { byDay, runBalances } from "@/lib/ledger";
import { limitsSchema } from "@/lib/limits";
import { clock, dayOf } from "@/lib/time";
import type { Viewer } from "@/server/access";
import { booksFor, type CompanyBooks } from "@/server/books";
import { importFile } from "@/server/importing";
import { readWorkbook } from "./workbook";
import { file, hasDataset, MBOX, world } from "./world";

const HOME = "https://app.example",
  book = (books: CompanyBooks[], q: Partial<Record<keyof Filters, string>> = {}) => {
    const made = transactionsBook({
      institution: "BAS Finance",
      by: "Monitoring lead",
      at: new Date("2026-12-31T16:30:00Z"),
      home: HOME,
      books,
      filters: filtersOf(q),
      held: 4,
    });
    return { ...made, ...readWorkbook(made.bytes) };
  },
  /** The rows of the register: everything under the headings. */
  register = (b: ReturnType<typeof book>) => {
    const { rows } = b.sheets.get("Transactions")!,
      heads = rows[5] as string[];
    return rows.slice(6).map((r) => Object.fromEntries(heads.map((h, i) => [h, r[i] ?? null])));
  };

/** A small company with whatever names and amounts are asked for. */
function madeUp(
  name: string,
  list: { party: string | null; kobo?: number; kind?: "credit" | "debit"; about?: string; at?: string }[],
  accounts = 1,
): CompanyBooks {
  const own = Array.from({ length: accounts }, (_, i) => ({
      id: `${name}-${i}`,
      bank: "First Bank",
      last4: `000${i}`,
      opening: 5_000_000_00,
      openedOn: "2026-01-01",
    })),
    entries = runBalances(
      Object.fromEntries(own.map((a) => [a.id, a.opening])),
      list.map((x, i) => ({
        id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
        accountId: own[i % accounts].id,
        reference: `REF${i}`,
        refOrder: i,
        kind: x.kind ?? "debit",
        amount: x.kobo ?? 1_000_00,
        at: new Date(x.at ?? Date.UTC(2026, 0, 1 + Math.floor(i / 40), 9, i % 40)),
        about: x.about ?? null,
        party: x.party,
        reported: null,
      })),
    ),
    opening = 5_000_000_00 * accounts;
  return {
    id: name,
    name,
    accounts: own,
    opening,
    openedOn: "2026-01-01",
    limits: limitsSchema.parse({}),
    entries,
    days: byDay(opening, "2026-01-01", entries),
    refused: [],
  } as unknown as CompanyBooks;
}

describe("a workbook", () => {
  it("names columns and counts days the way Excel does", () => {
    expect([1, 26, 27, 52, 53, 702, 703].map(letters)).toEqual(["A", "Z", "AA", "AZ", "BA", "ZZ", "AAA"]);
    expect([serial("1900-03-01"), serial("2026-12-31")]).toEqual([61, 46387]);
  });
  it("is a file that strict programs open: well-formed parts, each with its size in front", () => {
    const { bytes, parts } = book([madeUp("One", [{ party: "Someone" }])]);
    // Bit 3 says that the size comes later. LibreOffice, for one, turns such a file away when it holds a picture.
    const view = new DataView(bytes.buffer);
    let [at, count] = [0, 0];
    while (view.getUint32(at, true) === 0x04034b50) {
      expect(view.getUint16(at + 6, true) & 8).toBe(0);
      at += 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true) + view.getUint32(at + 18, true);
      count++;
    }
    expect(count).toBe(Object.keys(unzipSync(bytes)).length);
    for (const [name, xml] of Object.entries(parts)) {
      if (name.endsWith(".png")) continue;
      const open: string[] = [];
      for (const [, end, tag, , alone] of xml.matchAll(/<(\/?)([\w:]+)((?:\s[\w:]+="[^"<]*")*)\s*(\/?)>/g))
        if (end) expect(open.pop(), name).toBe(tag);
        else if (!alone) open.push(tag);
      expect(open, name).toEqual([]);
      expect(xml.replace(/<[^>]*>/g, ""), name).not.toMatch(/[<>]|&(?!(?:amp|lt|gt|quot);)/);
    }
    // Every part is listed, and every link between parts leads somewhere.
    const listed = [...parts["[Content_Types].xml"].matchAll(/PartName="\/([^"]+)"/g)].map((m) => m[1]);
    for (const p of listed) expect(parts[p], p).toBeDefined();
  });
  it("keeps text as text, whatever a bank's email says", () => {
    const names = [
        "=1+1",
        '=HYPERLINK("https://bad.example","x")',
        "@SUM(A1)",
        "+234",
        "-5",
        "_x0041_ Ltd",
        "a<b>&c\u0007",
      ],
      b = book([
        madeUp(
          "O'Brien & <Sons>",
          names.map((party) => ({ party, about: `Transfer to ${party}` })),
        ),
      ]);
    expect(register(b).map((r) => r["Counterparty or purpose"])).toEqual(names.map((n) => n.replace("\u0007", "")));
    for (const s of b.sheets.values())
      for (const { formula } of s.all) if (formula) expect(formula).not.toMatch(/bad\.example|1\+1|@SUM|\+234/);
    expect(b.parts["xl/workbook.xml"]).not.toContain("bad.example");
  });
  it("adds up names that Excel would take for a pattern or a number with a function that does not", () => {
    const b = book([
        madeUp(
          "One",
          ["A* Ltd", "A1 Ltd", "0012", "12", "Plain"].map((party) => ({ party })),
        ),
      ]),
      { rows, formula } = b.sheets.get("By counterparty")!;
    for (let n = 7; n < 12; n++)
      expect(formula(`D${n}`), String(rows[n][0])).toMatch(rows[n][0] === "Plain" ? /^SUMIFS/ : /^SUMPRODUCT/);
  });
  it("shows kobo only when some amount has them", () => {
    const styles = (kobo: number) => book([madeUp("One", [{ party: "A", kobo }])]).parts["xl/styles.xml"];
    expect(styles(1_000_00)).not.toContain("#,##0.00");
    expect(styles(1_000_01)).toContain("#,##0.00");
  });
  it("gives the balance of the company beside that of the account when there are several accounts", () => {
    const two = register(book([madeUp("Two", [{ party: "A" }, { party: "B" }], 2)]));
    expect(two[1]).toMatchObject({
      "Estimated account balance (₦)": 4_999_000,
      "Estimated company balance (₦)": 9_998_000,
    });
  });
  it("leaves the time empty when the bank gave only a day", () => {
    const [one] = register(book([madeUp("One", [{ party: "A", at: "2026-01-04T23:00:00Z" }])]));
    expect([one.Date, one["Time (WAT)"]]).toEqual([serial("2026-01-05"), null]);
  });
  it("holds ten thousand transactions over two years, and stays small", () => {
    const list = Array.from({ length: 10_000 }, (_, i) => ({
        party: `Partner ${i % 60}`,
        kind: i % 2 ? ("debit" as const) : ("credit" as const),
        kobo: 100_00 + i,
        at: new Date(Date.UTC(2025, 0, 1 + Math.floor(i / 14), 8, i % 60)).toISOString(),
      })),
      b = book([madeUp("Busy", list)]);
    expect(b.bytes.length).toBeLessThan(2_000_000);
    expect(register(b)).toHaveLength(10_000);
    expect(b.names).toContain("By month");
    expect(b.sheets.get("Transactions")!.cell("K4")).toBeCloseTo(
      list.filter((x) => x.kind === "credit").reduce((a, x) => a + x.kobo, 0) / 100,
      2,
    );
  });
  it("says so when nothing fits, and still opens", () => {
    const b = book([madeUp("One", [{ party: "A" }])], { q: "nothing like this", type: "credit" });
    expect(b.names).toEqual(["Transactions"]);
    expect(b.words).toEqual(expect.arrayContaining(["No transactions fit these filters.", "Only inflows"]));
  });
});

describe.runIf(hasDataset)("the workbook of the 200 emails", () => {
  let books: CompanyBooks[], mine: CompanyBooks[];
  const alpha = () => books.find((b) => b.name === "Alpha Commodities")!;
  beforeAll(async () => {
    const { db, lead, analyst } = (await world()) as unknown as { db: Db; lead: Viewer; analyst: Viewer };
    await importFile(db, lead, "all.mbox", file(MBOX));
    [books, mine] = [await booksFor(db, lead), await booksFor(db, analyst)];
  });

  it("has every transaction once, in order, with real dates and amounts", () => {
    const b = book(books),
      expected = books
        .flatMap((c) => c.entries.map((e) => ({ c, e })))
        .sort((x, y) => x.e.at.getTime() - y.e.at.getTime());
    expect(b.name).toBe("bas-finance-portfolio-transactions-2026-12-31.xlsx");
    expect(register(b)).toEqual(
      expected.map(({ c, e }) => {
        const [h, m] = clock(e.at).split(":").map(Number);
        return {
          Date: serial(dayOf(e.at)),
          "Time (WAT)": (h * 60 + m) / 1440,
          Company: c.name,
          Account: `${c.accounts[0].bank} ••${c.accounts[0].last4}`,
          Reference: e.reference,
          Description: e.about,
          "Counterparty or purpose": expect.any(String),
          Category: categoryOf(e).name,
          Type: e.kind === "credit" ? "Credit" : "Debit",
          "Inflow (₦)": e.kind === "credit" ? e.amount / 100 : null,
          "Outflow (₦)": e.kind === "debit" ? e.amount / 100 : null,
          "Estimated balance (₦)": e.estimate / 100,
          "Bank-reported balance (₦)": e.reported === null ? null : e.reported / 100,
          "Bank check": e.reported === null ? null : "Match",
        };
      }),
    );
    // Each reference opens its own transaction.
    const { formula } = b.sheets.get("Transactions")!;
    expected.forEach(({ e }, i) =>
      expect(formula(`F${6 + i}`)).toBe(`HYPERLINK("${HOME}/transactions/${e.id}","${e.reference}")`),
    );
  });
  it("says the same totals on every sheet, as formulas", () => {
    const b = book(books),
      all = b.sheets.get("Transactions")!,
      days = b.sheets.get("By day")!,
      summary = b.sheets.get("Summary")!;
    expect([all.cell("B4"), all.cell("K4"), all.cell("L4"), all.cell("M4")]).toEqual([
      "182 shown",
      238_600_000,
      244_065_000,
      -5_465_000,
    ]);
    expect(all.formula("K4")).toBe("SUBTOTAL(109,K6:K187)");
    expect(days.rows[18].slice(0, 5)).toEqual(["Total", 182, 238_600_000, 244_065_000, -5_465_000]);
    expect(days.cell("G17")).toBe(17_535_000);
    for (const name of ["By category", "By counterparty"]) {
      const totals = b.sheets
        .get(name)!
        .rows.flatMap((r) => (r ?? []).flatMap((x, i) => (x === "Total" ? [r.slice(i, i + 5)] : [])));
      expect(totals, name).toEqual([
        ["Total", 80, 238_600_000, null, 1],
        ["Total", 102, 244_065_000, null, 1],
      ]);
    }
    const said = summary.all.map((c) => c.value);
    for (const x of [
      238_600_000,
      244_065_000,
      -5_465_000,
      17_535_000,
      "80 credits",
      "137 of 137",
      "0 of 2",
      "182 transactions",
    ])
      expect(said, String(x)).toContain(x);
  });
  it("shows how one company stands against its minimum, by the day", () => {
    const b = book(books, { company: alpha().id }),
      { rows, formula } = b.sheets.get("By day")!,
      said = b.sheets.get("Summary")!.all.map((c) => c.value);
    expect(rows[5].slice(5)).toEqual(["Lowest balance of the day (₦)", "Balance at the end (₦)", "Minimum (₦)"]);
    expect(rows[6].at(6)).toBe(8_000_000);
    expect(rows.slice(7, 18).map((r) => r[5])).toEqual(alpha().days.map((d) => d.low / 100));
    expect(rows.slice(7, 18).map((r) => r[6])).toEqual(alpha().days.map((d) => d.close / 100));
    expect(formula("H8")).toBe("H7+F8");
    for (const x of [2_655_000, 395_000, "9 of 11", "48 of 48", "Minimum ₦2,000,000", 8_500_000])
      expect(said, String(x)).toContain(x);
    expect(b.words.some((w) => w.includes("TXNFAILED, ₦7,500,000 on 30 Dec 2026, 17:59 (Insufficient funds)"))).toBe(
      true,
    );
    expect(b.words.join(" ")).not.toMatch(/Horizon|HB\d/);
  });
  it("is narrowed down like the page, says how, and claims no balance for a day it has only part of", () => {
    const b = book(books, { category: "fuel", from: "2026-12-24", to: "2026-12-28" }),
      rows = register(b),
      expected = books.flatMap((c) =>
        c.entries.filter(
          (e) => categoryOf(e).id === "fuel" && dayOf(e.at) >= "2026-12-24" && dayOf(e.at) <= "2026-12-28",
        ),
      );
    expect(rows.length).toBe(expected.length);
    expect(new Set(rows.map((r) => r.Category))).toEqual(new Set(["Fuel"]));
    expect(b.words.some((w) => w.includes("Only category Fuel. Asked for: 24 to 28 December 2026"))).toBe(true);
    expect(b.sheets.get("By day")!.rows[5]).toHaveLength(5);
    expect(b.words.join(" ")).not.toMatch(/Lowest estimated balance|Balance at the end/);
  });
  it("starts from the balance before the first day when only some days are asked for", () => {
    const b = book(books, { company: alpha().id, from: "2026-12-24", to: "2026-12-27" }),
      { rows } = b.sheets.get("By day")!;
    expect(rows[6][0]).toBe("Balance at the start of 24 Dec 2026");
    expect(rows[6][6]).toBe(4_720_000);
    expect(rows.slice(7, 11).map((r) => r[6])).toEqual([4_420_000, 2_645_000, 395_000, 555_000]);
  });
  it("holds nothing about companies that are not theirs", () => {
    for (const q of [{}, { company: books.find((b) => b.name === "Horizon Trading")!.id }])
      expect(Object.values(book(mine, q).parts).join("")).not.toMatch(/Horizon|HB\d{3}/);
    expect(register(book(mine))).toHaveLength(91);
  });
});
