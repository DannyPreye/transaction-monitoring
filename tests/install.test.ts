import { count } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as s from "@/db/schema";
import { bankCheck } from "@/lib/ledger";
import { cashNow } from "@/lib/words";
import { viewerIn, workspacesFor } from "@/server/workspaces";
import { booksFor } from "@/server/books";
import { install } from "@/server/install";
import { otherPortfolio } from "./made-up/portfolio";
import { bytes, CSV, file, hasDataset, MBOX, nothing } from "./world";

const HASH = "not-a-real-hash",
  readme = "dataset/README.txt",
  house = (companies: string[] = []) => ({
    name: "Lantern Capital",
    domain: "lantern.example",
    people: [
      { name: "Lead", email: "Lead@Lantern.example", role: "lead" },
      { name: "Analyst", email: "analyst@lantern.example", role: "analyst", companies },
    ],
  });

describe("a new installation", () => {
  it("starts with its people and nothing else when there are no files", async () => {
    const db = await nothing();
    expect(await install(db, house(), HASH)).toEqual({
      name: "Lantern Capital",
      people: ["lead@lantern.example", "analyst@lantern.example"],
      companies: 0,
      transactions: 0,
    });
    for (const t of [s.companies, s.accounts, s.banks, s.emails, s.imports])
      expect((await db.select({ n: count() }).from(t))[0].n).toBe(0);
    // A second time changes nothing, whatever the file says by then.
    expect(await install(db, { ...house(), name: "Someone else" }, HASH, [])).toBeNull();
    expect((await db.select().from(s.institutions)).map((i) => i.name)).toEqual(["Lantern Capital"]);
  });
  it("loads files of companies and banks that it has never seen, with the list that came with them", async () => {
    const db = await nothing(),
      made = (await install(db, house(["Orion Textiles"]), HASH, [{ name: "a.zip", bytes: otherPortfolio() }]))!,
      [lead, analyst] = await db.select({ id: s.user.id }).from(s.user).orderBy(s.user.createdAt);
    expect(made).toMatchObject({ companies: 3, transactions: 120 });
    const books = await booksFor(db, (await viewerIn(db, lead.id))!);
    expect(books.map((b) => [b.name, cashNow(b), bankCheck(b.entries).given === bankCheck(b.entries).agree])).toEqual([
      ["Delta Foods", 2_750_299_00, true],
      ["Orion Textiles", 9_292_402_00, true],
      ["Vega Logistics", 5_642_299_00, true],
    ]);
    // An analyst sees the companies the file names, and nothing else.
    const theirs = (await viewerIn(db, analyst.id))!;
    expect((await booksFor(db, theirs)).map((b) => b.name)).toEqual(["Orion Textiles"]);
    expect(await workspacesFor(db, theirs)).toHaveLength(1);
  });
  it("adds no account by itself when no list came with the emails", async () => {
    const db = await nothing(),
      list = "Company,Bank,Account,Liquidity floor\nCedar Mills,Meridian Bank,4821,500000\n";
    // A list with no opening balance is not enough either: the app never makes one up.
    expect(await install(db, house(), HASH, [{ name: "list.csv", bytes: bytes(list) }])).toMatchObject({
      companies: 0,
    });
  });
  it("refuses an organisation without a lead, because nobody could ever load anything", async () => {
    const db = await nothing();
    await expect(install(db, { ...house(), people: house().people.slice(1) }, HASH)).rejects.toThrow("must be a lead");
  });
});

it.runIf(hasDataset)("sets everything up from the supplied folder, with both of its formats in it", async () => {
  const db = await nothing(),
    files = [readme, MBOX, CSV].map((path) => ({ name: path.split("/")[1], bytes: file(path) }));
  expect(await install(db, house(["Alpha Commodities"]), HASH, files)).toMatchObject({
    companies: 2,
    transactions: 182,
  });
  const [lead, analyst] = await db.select({ id: s.user.id }).from(s.user).orderBy(s.user.createdAt),
    books = await booksFor(db, (await viewerIn(db, lead.id))!);
  expect(books.map((b) => [b.name, b.accounts[0].bank, cashNow(b), b.limits.floor, b.limits.large])).toEqual([
    ["Alpha Commodities", "Bank A", 2_655_000_00, 2_000_000_00, 5_000_000_00],
    ["Horizon Trading", "Bank B", 14_880_000_00, 5_000_000_00, 10_000_000_00],
  ]);
  expect(books.map((b) => bankCheck(b.entries))).toMatchObject([
    { given: 48, agree: 48 },
    { given: 89, agree: 89 },
  ]);
  expect(await db.select().from(s.alerts)).toHaveLength(41);
  expect((await booksFor(db, (await viewerIn(db, analyst.id))!)).map((b) => b.name)).toEqual(["Alpha Commodities"]);
});
