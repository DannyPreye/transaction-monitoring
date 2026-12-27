import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as s from "@/db/schema";
import { bankCheck, totals } from "@/lib/ledger";
import { otherPortfolio } from "@/lib/sample-portfolio";
import { openAll } from "@/lib/upload";
import { cashNow } from "@/lib/words";
import { booksFor } from "@/server/books";
import { importFile, importMail } from "@/server/importing";
import { keepList, missingFrom, setUp } from "@/server/setup";
import { makeWorkspace, viewerIn } from "@/server/workspaces";
import { file, hasDataset, MBOX, snapshot, world } from "./world";

/**
 * The second set of companies that the import page offers. The figures here come from scripts/check_portfolio.py, a
 * separate program in another language that shares no code with the app.
 */
const KNOWN = [
  {
    name: "Delta Foods",
    moneyIn: 26_456_350_50,
    moneyOut: 35_706_051_50,
    now: 2_750_299_00,
    lowest: 2_285_299_00,
    floor: 3_000_000_00,
  },
  {
    name: "Orion Textiles",
    moneyIn: 24_944_402_00,
    moneyOut: 22_152_000_00,
    now: 9_292_402_00,
    lowest: 4_569_350_50,
    floor: null,
  },
  {
    name: "Vega Logistics",
    moneyIn: 45_878_350_50,
    moneyOut: 60_236_051_50,
    now: 5_642_299_00,
    lowest: 4_306_299_00,
    floor: 6_000_000_00,
  },
];

describe("a portfolio of other companies, at banks the app has never seen", async () => {
  const { db, lead } = await world();
  if (hasDataset) await importFile(db, lead, "all.mbox", file(MBOX));
  const before = await snapshot(db, lead),
    { mail, listed } = await openAll([{ name: "made-up-portfolio.zip", bytes: otherPortfolio() }]),
    v = (await viewerIn(db, lead.userId, await makeWorkspace(db, lead, { name: "Other companies" })))!;
  await keepList(db, v, listed);

  it("records nothing until somebody says whose accounts these are", async () => {
    expect(mail).toHaveLength(1);
    const { total, counts } = await importMail(db, v, mail[0]);
    expect(total).toBe(128);
    expect(counts).toMatchObject({ posted: 0, held: 124, repeat: 3, notice: 1 });
    expect(await booksFor(db, v)).toEqual([]);
  });

  it("gives the figures that a separate program works out", async () => {
    const { senders, accounts } = await missingFrom(db, v);
    // The fourth account is in the emails but on no list, so it stays out.
    expect(accounts.map((a) => [a.last4, !!a.listed]).sort()).toEqual([
      ["2468", true],
      ["3579", true],
      ["8642", true],
      ["9090", false],
    ]);
    await setUp(db, v, {
      senders: Object.fromEntries(senders.map((x, i) => [i, { domain: x.domain, name: x.name }])),
      accounts: Object.fromEntries(
        accounts
          .filter((a) => a.listed)
          .map((a, i) => [
            i,
            {
              domain: a.domain ?? undefined,
              bank: a.bank ?? undefined,
              last4: a.last4,
              company: a.listed!.company,
              opening: String(a.listed!.opening! / 100),
              openedOn: a.listed!.openedOn!,
              floor: String(a.listed!.floor! / 100),
              large: String(a.listed!.large! / 100),
            },
          ]),
      ),
    });
    const books = await booksFor(db, v);
    expect(books.map((b) => b.name)).toEqual(KNOWN.map((k) => k.name));
    for (const [i, k] of KNOWN.entries()) {
      const b = books[i],
        t = totals(b.entries),
        bank = bankCheck(b.entries);
      expect({
        name: b.name,
        moneyIn: t.moneyIn,
        moneyOut: t.moneyOut,
        now: cashNow(b),
        lowest: Math.min(...b.entries.map((e) => e.total)),
      }).toEqual({ name: k.name, moneyIn: k.moneyIn, moneyOut: k.moneyOut, now: k.now, lowest: k.lowest });
      expect([b.entries.length, bank.given, bank.agree]).toEqual([40, 27, 27]);
      if (k.floor) expect([b.limits.floor, cashNow(b) < b.limits.floor]).toEqual([k.floor, true]);
    }
    const left = await db.select().from(s.emails).where(eq(s.emails.institutionId, v.institutionId));
    expect(left.filter((e) => e.result === "held").map((e) => e.reason)).toHaveLength(2);
    expect(left.filter((e) => e.result === "failed")).toHaveLength(1);
  });

  it("raises alerts from its own thresholds", async () => {
    const rules = async (name: string) => {
      const b = (await booksFor(db, v)).find((x) => x.name === name)!;
      return new Set((await db.select().from(s.alerts).where(eq(s.alerts.companyId, b.id))).map((a) => a.rule));
    };
    expect([...(await rules("Delta Foods"))]).toEqual(expect.arrayContaining(["low-balance", "large-payment"]));
    expect([...(await rules("Vega Logistics"))]).toContain("low-balance");
  });

  it("changes nothing in the portfolio that was there first", async () => {
    const after = await snapshot(db, lead);
    expect(after.companies).toEqual(before.companies);
    expect(after.alerts).toEqual(before.alerts);
    if (hasDataset)
      expect((await booksFor(db, lead)).map((b) => [b.name, b.entries.length, cashNow(b)])).toEqual([
        ["Alpha Commodities", 91, 2_655_000_00],
        ["Horizon Trading", 91, 14_880_000_00],
      ]);
  });
});
