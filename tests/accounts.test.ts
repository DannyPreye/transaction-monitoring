import { and, eq, isNull, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { openAll } from "@/lib/upload";
import { NotFound, Refused, type Viewer } from "@/server/access";
import {
  accountHere,
  addAccount,
  addCompany,
  changeAccount,
  removeAccount,
  removeCompany,
  renameCompany,
} from "@/server/accounts";
import { addNote } from "@/server/alerts";
import { booksFor } from "@/server/books";
import { importFile, importMail } from "@/server/importing";
import { alertA, alertB, BANK_B, bytes, mailbox, snapshot, world } from "./world";

let db: Db, lead: Viewer, analyst: Viewer, other: Viewer;
beforeEach(async () => ({ db, lead, analyst, other } = await world()));

const book = async (name = "Alpha", v = lead) => (await booksFor(db, v)).find((b) => b.name.startsWith(name))!;
const closing = async (name = "Alpha") => {
  const b = await book(name);
  return (b.entries.at(-1)?.total ?? b.opening) / 100;
};
const send = (...mails: Parameters<typeof mailbox>) => importFile(db, lead, "more.mbox", mailbox(...mails));
const load = async (name: string, text: string, account?: string) => {
  const { mail } = await openAll([{ name, bytes: bytes(text) }], await accountHere(db, lead, account));
  return importMail(db, lead, mail[0]);
};
/** What an analyst is told when only a lead may do something. */
const LEADS = "Only a monitoring lead can do that.";
const live = () => db.select().from(s.alerts).where(isNull(s.alerts.withdrawnAt));
const results = async () =>
  (await db.select({ r: s.emails.result, why: s.emails.reason }).from(s.emails))
    .map((e) => [e.r, e.why].filter(Boolean).join(" "))
    .sort();

/** What the form on "Add a company" sends. */
const NEW = {
  companyId: "new",
  companyName: "Cedar Mills",
  bank: "new",
  bankName: "Meridian Bank",
  bankFrom: "",
  last4: "4821",
  opening: "5,000,000",
  openedOn: "2027-01-01",
  floor: "1,000,000",
  large: "2,000,000",
};
/** Two weeks of payments for Alpha, one of them told twice, and one for Horizon. */
const FOUR = [
  { id: "1@x", body: alertA({ ref: "TXN201", amount: "NGN 6,500,000.00", at: "22-Dec-2026 09:00" }) },
  { id: "2@x", body: alertA({ ref: "TXN201", amount: "NGN 6,500,000.00", at: "22-Dec-2026 09:00" }) },
  { id: "3@x", body: alertA({ ref: "TXN202", amount: "NGN 1,000,000.00", at: "28-Dec-2026 09:00", kind: "CREDIT" }) },
  { id: "4@x", from: BANK_B, body: alertB({ ref: "HB201", amount: "₦250,000.00", at: "23/12/2026 10:15 AM" }) },
] satisfies Parameters<typeof mailbox>;

describe("adding a company, then loading its data", () => {
  it("takes a company, its bank and its thresholds, and then a statement that names none of them", async () => {
    const { companyId, company } = await addAccount(db, lead, NEW);
    expect(company).toBe("Cedar Mills");
    const empty = await book("Cedar");
    expect([empty.id, empty.opening, empty.entries.length]).toEqual([companyId, 500_000_000, 0]);
    expect(empty.limits).toMatchObject({ floor: 100_000_000, large: 200_000_000 });
    const r = await load(
      "statement.csv",
      'Date,Description,Money in,Money out,Balance\n02/01/2027,Diesel,,"2,500,000.00","2,500,000.00"\n03/01/2027,Sales,"750,000.00",,"3,250,000.00"\n04/01/2027,Wages,,"2,400,000.00","850,000.00"',
      empty.accounts[0].id,
    );
    expect(r.counts).toMatchObject({ posted: 3, held: 0 });
    const full = await book("Cedar");
    expect(full.entries.map((e) => [e.about, e.total / 100, e.total === e.reported])).toEqual([
      ["Diesel", 2_500_000, true],
      ["Sales", 3_250_000, true],
      ["Wages", 850_000, true],
    ]);
    const raised = (await live()).filter((a) => a.companyId === companyId).map((a) => a.rule);
    expect(raised).toContain("low-balance");
    expect(raised.filter((x) => x === "large-payment")).toHaveLength(2);
    // Nobody else's figures moved.
    expect([await closing(), await closing("Horizon")]).toEqual([8_000_000, 15_000_000]);
  });

  it("says beside the field what is wrong", async () => {
    const wrong = async (change: object) => {
      const e = await addAccount(db, lead, { ...NEW, ...change }).then(
        () => null,
        (x) => x,
      );
      return e?.issues?.map((i: { path: string[] }) => i.path[0]) ?? e;
    };
    expect(await wrong({ companyName: " " })).toEqual(["companyName"]);
    expect(await wrong({ companyName: "alpha commodities" })).toEqual(["companyName"]);
    expect(await wrong({ bankName: "" })).toEqual(["bankName"]);
    expect(await wrong({ bankFrom: "not an address" })).toEqual(["bankFrom"]);
    expect(await wrong({ last4: "12" })).toEqual(["last4"]);
    expect(await wrong({ opening: "about five million" })).toEqual(["opening"]);
    expect(await wrong({ openedOn: "yesterday" })).toEqual(["openedOn"]);
    expect(await wrong({ bank: "Bank A", last4: "1234" })).toEqual(["last4"]);
    expect(await wrong({ bank: "Nobody's bank" })).toEqual(["bank"]);
    expect((await booksFor(db, lead)).length).toBe(2);
  });

  it("is only for the monitoring lead, and only inside their own portfolio", async () => {
    await expect(addAccount(db, analyst, NEW)).rejects.toThrow(LEADS);
    const mine = (await book()).accounts[0].id;
    await expect(accountHere(db, other, mine)).rejects.toThrow(NotFound);
    await expect(accountHere(db, analyst, mine)).rejects.toThrow(LEADS);
    await expect(accountHere(db, lead, "not-an-id")).rejects.toThrow(NotFound);
  });
});

describe("a company with accounts at two banks", () => {
  const { companyName, floor, large, companyId, ...first } = NEW,
    second = { ...first, bankName: "Harbour Bank", last4: "7710", opening: "1,500,000", openedOn: "2027-01-03" },
    TWO = { companyName, floor, large, accounts: { 0: first, 3: second } };
  void companyId;

  it("is added in one step, and its balances are added up", async () => {
    const { companyId: id, company } = await addCompany(db, lead, TWO);
    expect(company).toBe("Cedar Mills");
    const empty = await book("Cedar");
    expect([empty.id, empty.opening / 100, empty.openedOn]).toEqual([id, 6_500_000, "2027-01-01"]);
    expect(empty.accounts.map((a) => [a.bank, a.last4, a.opening / 100, a.openedOn])).toEqual([
      ["Meridian Bank", "4821", 5_000_000, "2027-01-01"],
      ["Harbour Bank", "7710", 1_500_000, "2027-01-03"],
    ]);
    const of = (last4: string) => empty.accounts.find((a) => a.last4 === last4)!.id;
    await load("one.csv", 'Date,Description,Money in,Money out\n02/01/2027,Diesel,,"4,500,000.00"', of("4821"));
    await load("two.csv", 'Date,Description,Money in,Money out\n04/01/2027,Wages,,"1,200,000.00"', of("7710"));
    const full = await book("Cedar");
    // Each payment stays with its own account. The company has what is in both.
    expect(full.entries.map((e) => [e.about, e.accountId === of("4821"), e.estimate / 100, e.total / 100])).toEqual([
      ["Diesel", true, 500_000, 2_000_000],
      ["Wages", false, 300_000, 800_000],
    ]);
    // ₦500,000 in one account is no alert while there is ₦2,000,000 in both. ₦800,000 in both is.
    const low = (await live()).filter((a) => a.companyId === id && a.rule === "low-balance");
    expect(low).toHaveLength(1);
    expect(`${low[0].title} ${low[0].why}`).toContain("₦800,000");
    const said = await db.select({ said: s.activity.summary }).from(s.activity).where(eq(s.activity.companyId, id));
    expect(said.map((x) => x.said)).toContain(
      "Added Cedar Mills's Meridian Bank account ending 4821, opening at ₦5,000,000, and Harbour Bank account ending 7710, opening at ₦1,500,000",
    );
  });

  it("says beside the right account what is wrong, and then saves none of it", async () => {
    const wrong = async (raw: unknown) => {
      const e = await addCompany(db, lead, raw).then(
        () => null,
        (x) => x,
      );
      return e?.issues?.map((i: { path: string[]; message: string }) => [i.path.join("."), i.message]) ?? e;
    };
    const with2 = (change: object) => ({ ...TWO, accounts: { 0: first, 3: { ...second, ...change } } });
    expect(await wrong(with2({ last4: "77" }))).toEqual([["accounts.3.last4", "Enter the last four digits."]]);
    expect(await wrong(with2({ bankName: "" }))).toEqual([["accounts.3.bankName", "Enter the bank's name."]]);
    expect(await wrong(with2({ bank: "Nobody's bank" }))).toEqual([["accounts.3.bank", "Choose a bank."]]);
    // The same account again, at a bank whose name is written in other capitals.
    expect(await wrong(with2({ bankName: "MERIDIAN bank", last4: "4821" }))).toEqual([
      ["accounts.3.last4", "The Meridian Bank account ending 4821 is in this form twice."],
    ]);
    expect(await wrong(with2({ bank: "Bank A", last4: "1234" }))).toEqual([
      ["accounts.3.last4", "The Bank A account ending 1234 already belongs to Alpha Commodities."],
    ]);
    expect(await wrong({ ...TWO, companyName: "horizon trading" })).toEqual([
      ["companyName", "horizon trading is already here. Open it to add another bank account."],
    ]);
    expect(await wrong({ ...TWO, accounts: {} })).toEqual([["accounts", "Add its bank account."]]);
    await expect(addCompany(db, analyst, TWO)).rejects.toThrow(LEADS);
    // Not even the first account, or its bank.
    expect((await booksFor(db, lead)).map((b) => b.name)).toEqual(["Alpha Commodities", "Horizon Trading"]);
    expect(await db.select().from(s.accounts).where(eq(s.accounts.bank, "Meridian Bank"))).toEqual([]);
  });

  it("reads the notifications that were waiting for either account", async () => {
    for (const name of ["Alpha", "Horizon"]) await removeCompany(db, lead, (await book(name)).id);
    expect((await send(...FOUR)).counts).toMatchObject({ posted: 0, held: 4 });
    const { read } = await addCompany(db, lead, {
      ...TWO,
      companyName: "Alpha Group",
      accounts: {
        0: { ...first, bank: "Bank A", last4: "1234", opening: "8,000,000", openedOn: "2026-12-21" },
        1: { ...second, bank: "Bank B", last4: "5678", opening: "15,000,000", openedOn: "2026-12-21" },
      },
    });
    expect(read).toBe(4);
    const group = await book("Alpha Group");
    expect(group.entries.map((e) => [e.reference, e.total / 100])).toEqual([
      ["TXN201", 16_500_000],
      ["HB201", 16_250_000],
      ["TXN202", 17_250_000],
    ]);
  });

  it("never guesses which account a statement is for", async () => {
    await addCompany(db, lead, TWO);
    await expect(load("which.csv", "Date,Description,Money in,Money out\n02/01/2027,Diesel,,100")).rejects.toThrow(
      "This table does not say which account or which bank its transactions are at. Add a column called Account and one called Bank, or choose its account on the page of its company.",
    );
  });
});

describe("correcting a company", () => {
  it("renames it everywhere, and keeps two from having one name", async () => {
    await send(...FOUR);
    const id = (await book()).id;
    await renameCompany(db, lead, id, { name: "Alpha Commodities Limited" });
    expect((await book()).name).toBe("Alpha Commodities Limited");
    // The same name in other capitals is a correction of this one, not a second company.
    await renameCompany(db, lead, id, { name: "ALPHA Commodities Limited" });
    await expect(renameCompany(db, lead, id, { name: "horizon trading" })).rejects.toThrow(/already here/);
    await expect(renameCompany(db, lead, id, { name: " " })).rejects.toThrow();
    await expect(renameCompany(db, analyst, id, { name: "Mine" })).rejects.toThrow(LEADS);
    await expect(renameCompany(db, other, id, { name: "Mine" })).rejects.toThrow(NotFound);
    expect((await booksFor(db, lead)).map((b) => b.name).sort()).toEqual([
      "ALPHA Commodities Limited",
      "Horizon Trading",
    ]);
  });

  it("works every balance and alert out again when the opening balance was wrong", async () => {
    await send(...FOUR);
    expect(await closing()).toBe(2_500_000);
    expect((await live()).map((a) => a.rule)).toContain("low-balance");
    const { id } = (await book()).accounts[0];
    expect(await changeAccount(db, lead, id, { opening: "18,000,000", openedOn: "2026-12-21" })).toEqual({
      changed: true,
      read: 0,
    });
    expect(await closing()).toBe(12_500_000);
    expect((await live()).map((a) => a.rule)).not.toContain("low-balance");
    expect(await changeAccount(db, lead, id, { opening: "18000000", openedOn: "2026-12-21" })).toMatchObject({
      changed: false,
    });
  });

  it("stops counting payments from before a later start, and counts them again when it moves back", async () => {
    await send(...FOUR);
    const before = await snapshot(db, lead),
      { id } = (await book()).accounts[0];
    await changeAccount(db, lead, id, { opening: "1,500,000", openedOn: "2026-12-25" });
    const b = await book();
    expect(b.entries.map((e) => [e.reference, e.total / 100])).toEqual([["TXN202", 2_500_000]]);
    // The payment and the second email about it wait together, and Horizon is left alone.
    expect(await results()).toEqual(["held early", "held early", "posted", "posted"]);
    const back = await changeAccount(db, lead, id, { opening: "8,000,000", openedOn: "2026-12-21" });
    expect(back).toEqual({ changed: true, read: 2 });
    expect(await results()).toEqual(["copy", "posted", "posted", "posted"]);
    expect(await snapshot(db, lead)).toEqual(before);
  });

  it("is refused to others", async () => {
    const { id } = (await book()).accounts[0],
      x = { opening: "1", openedOn: "2026-12-21" };
    await expect(changeAccount(db, analyst, id, x)).rejects.toThrow(LEADS);
    await expect(changeAccount(db, other, id, x)).rejects.toThrow(NotFound);
  });
});

describe("removing", () => {
  it("removes a company with everything about it, and nothing about the others", async () => {
    await send(...FOUR);
    const { id } = await book(),
      horizon = await book("Horizon"),
      [low] = (await live()).filter((a) => a.companyId === id);
    await addNote(db, lead, { alertId: low.id }, { body: "Called the finance team." });
    expect(await removeCompany(db, lead, id)).toBe("Alpha Commodities");
    expect((await booksFor(db, lead)).map((b) => b.name)).toEqual(["Horizon Trading"]);
    expect((await book("Horizon")).entries).toEqual(horizon.entries);
    const left = async (t: typeof s.alerts | typeof s.notes | typeof s.transactions | typeof s.emails) =>
      (await db.select({ n: sql<number>`count(*)::int` }).from(t))[0].n;
    expect([await left(s.transactions), await left(s.emails), await left(s.notes)]).toEqual([1, 1, 0]);
    expect((await live()).some((a) => a.companyId === id)).toBe(false);
    // The history of the import still adds up to the four emails in the file.
    const lines = await db.select().from(s.importLines);
    expect(lines).toHaveLength(4);
    expect(lines.filter((l) => l.why === "Removed with Alpha Commodities.")).toHaveLength(3);
  });

  it("can be loaded again afterwards, with the same result", async () => {
    await send(...FOUR);
    const before = await snapshot(db, lead),
      { id } = await book();
    await removeCompany(db, lead, id);
    await addAccount(db, lead, {
      ...NEW,
      companyName: "Alpha Commodities",
      bank: "Bank A",
      last4: "1234",
      opening: "8,000,000",
      openedOn: "2026-12-21",
      floor: "2,000,000",
      large: "5,000,000",
    });
    const r = await send(...FOUR);
    expect(r.counts).toMatchObject({ posted: 1 + 1, copy: 1, repeat: 1, held: 0 });
    expect(await snapshot(db, lead)).toEqual(before);
  });

  it("removes one account of several, but never the only one", async () => {
    await send(...FOUR);
    const b = await book();
    await expect(removeAccount(db, lead, b.accounts[0].id)).rejects.toThrow(Refused);
    await addAccount(db, lead, { ...NEW, companyId: b.id, last4: "9900", openedOn: "2026-12-21" });
    const two = await book(),
      added = two.accounts.find((a) => a.last4 === "9900")!;
    await load("extra.csv", 'Date,Description,Type,Amount\n28/12/2026,Sales,Credit,"100,000"', added.id);
    expect(await closing()).toBe(2_500_000 + 5_100_000);
    await removeAccount(db, lead, added.id);
    expect(await closing()).toBe(2_500_000);
    expect((await book()).entries.map((e) => e.reference)).toEqual(["TXN201", "TXN202"]);
  });

  it("is refused to others", async () => {
    const { id, accounts } = await book();
    await expect(removeCompany(db, analyst, id)).rejects.toThrow(LEADS);
    await expect(removeCompany(db, other, id)).rejects.toThrow(NotFound);
    await expect(removeAccount(db, analyst, accounts[0].id)).rejects.toThrow(LEADS);
    await expect(removeAccount(db, other, accounts[0].id)).rejects.toThrow(NotFound);
    expect((await booksFor(db, lead)).length).toBe(2);
  });

  it("keeps the activity of what was done, without the company", async () => {
    await removeCompany(db, lead, (await book()).id);
    const said = await db
      .select({ text: s.activity.summary })
      .from(s.activity)
      .where(and(eq(s.activity.institutionId, lead.institutionId), eq(s.activity.action, "account")));
    expect(said.map((x) => x.text)).toContain("Removed Alpha Commodities with everything about it");
  });
});
