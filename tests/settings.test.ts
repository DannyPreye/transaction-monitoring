import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { openAll } from "@/lib/upload";
import type { Viewer } from "@/server/access";
import { banksFor } from "@/server/banks";
import { booksFor } from "@/server/books";
import { importFile, importMail } from "@/server/importing";
import { addAddress, changeBank, changePortfolio, portfolioHere, removeAddress } from "@/server/settings";
import { makeWorkspace, viewerIn } from "@/server/workspaces";
import { alertA, bytes, mailbox, snapshot, world } from "./world";

let db: Db, lead: Viewer, analyst: Viewer;
beforeEach(async () => ({ db, lead, analyst } = await world()));
const book = async (name = "Alpha") => (await booksFor(db, lead)).find((b) => b.name.startsWith(name))!;
const refs = async () => (await book()).entries.map((e) => e.reference);
const send = (...mails: Parameters<typeof mailbox>) => importFile(db, lead, "more.mbox", mailbox(...mails));
const load = async (text: string) => {
  const { mail } = await openAll([{ name: "statement.csv", bytes: bytes(text) }]);
  return (await importMail(db, lead, mail[0])).counts;
};
const row = (bank: string, ref: string, day = "02/01/2027") =>
  `Date,Bank,Account,Type,Amount,Description,Reference\n${day},${bank},1234,Debit,"10,000",Fuel,${ref}`;
const names = async () => (await banksFor(db, lead.institutionId)).map((b) => b.name).sort();
const problem = (work: Promise<unknown>) =>
  work.then(
    () => "nothing wrong",
    (e) => e.issues?.map((i: { path: string[] }) => i.path[0]).join() ?? e.message,
  );
const LEADS = "Only a monitoring lead can do that.";

describe("correcting a bank", () => {
  it("renames it everywhere, and still understands the older name", async () => {
    await send({ body: alertA({ ref: "TXN401", amount: "NGN 1,000.00", at: "01-Jan-2027 09:00" }) });
    await load(row("Bank A", "S1"));
    const before = await snapshot(db, lead);
    await changeBank(db, lead, "Bank A", { name: "First Meridian" });
    expect(await names()).toEqual(["Bank B", "First Meridian"]);
    expect((await book()).accounts[0].bank).toBe("First Meridian");
    expect((await snapshot(db, lead)).companies).toEqual(before.companies);
    // Its emails still come from the same address, and older statements use the older name.
    const r = await send({ body: alertA({ ref: "TXN402", amount: "NGN 2,000.00", at: "03-Jan-2027 09:00" }) });
    expect(r.counts.posted).toBe(1);
    expect(await load(row("Bank A", "S2"))).toMatchObject({ posted: 1 });
    expect(await load(row("first meridian", "S3"))).toMatchObject({ posted: 1 });
    // The same file again is the same rows.
    expect(await load(row("Bank A", "S1"))).toMatchObject({ posted: 0, repeat: 1 });

    // Twice corrected, and then back to what it was.
    await changeBank(db, lead, "First Meridian", { name: "Meridian" });
    expect(await load(row("Bank A", "S4"))).toMatchObject({ posted: 1 });
    expect(await load(row("First Meridian", "S5"))).toMatchObject({ posted: 1 });
    await changeBank(db, lead, "Meridian", { name: "Bank A" });
    expect(await load(row("Meridian", "S6"))).toMatchObject({ posted: 1 });
    expect(await names()).toEqual(["Bank A", "Bank B"]);
  });

  it("refuses a name that another bank has, now or before", async () => {
    expect(await problem(changeBank(db, lead, "Bank A", { name: "bank b" }))).toBe("name");
    await changeBank(db, lead, "Bank B", { name: "Coastal" });
    expect(await problem(changeBank(db, lead, "Bank A", { name: "Bank B" }))).toBe("name");
    expect(await problem(changeBank(db, lead, "Bank A", { name: "" }))).toBe("name");
    expect(await problem(changeBank(db, lead, "Nobody's", { name: "Mine" }))).toContain("does not exist");
    expect(await problem(changeBank(db, analyst, "Bank A", { name: "Mine" }))).toBe(LEADS);
  });

  it("reads what waited once it is said that a bank never gives a reference", async () => {
    const body = alertA({ ref: "", amount: "NGN 5,000.00", at: "02-Jan-2027 09:00", balance: "NGN 7,995,000.00" });
    expect((await send({ body })).counts).toMatchObject({ posted: 0, held: 1 });
    expect(await changeBank(db, lead, "Bank A", { name: "Bank A", noRefs: "yes" })).toMatchObject({ read: 1 });
    expect((await book()).entries.map((e) => [e.about, e.total === e.reported])).toEqual([
      ["Transfer to XYZ Suppliers", true],
    ]);
  });
});

describe("the addresses that are trusted", () => {
  const body = alertA({ ref: "TXN410", amount: "NGN 1,000.00", at: "02-Jan-2027 09:00" }),
    from = "Alerts <alerts@bank-a-notify.example>";
  it("reads the emails that waited for an address", async () => {
    expect((await send({ from, body })).counts).toMatchObject({ posted: 0, held: 1 });
    expect(await addAddress(db, lead, { bank: "bank a", address: "alerts@bank-a-notify.example" })).toEqual({
      name: "Bank A",
      read: 1,
    });
    expect(await refs()).toEqual(["TXN410"]);
  });

  it("stops trusting one, and keeps what is recorded", async () => {
    await send({ body });
    await removeAddress(db, lead, "bank-a.example");
    expect(await refs()).toEqual(["TXN410"]);
    const later = await send({ body: alertA({ ref: "TXN411", amount: "NGN 1.00", at: "03-Jan-2027 09:00" }) });
    expect(later.counts).toMatchObject({ posted: 0, held: 1 });
  });

  it("refuses addresses that prove nothing", async () => {
    const say = (address: string) => problem(addAddress(db, lead, { bank: "Bank A", address }));
    expect(await say("someone@gmail.com")).toContain("Anyone can have an address");
    expect(await say("bas-finance.example")).toContain("your own organisation");
    expect(await say("bank-b.example")).toContain("already count as Bank B");
    expect(await say("not an address")).toBe("address");
    expect(await problem(addAddress(db, analyst, { bank: "Bank A", address: "x.example" }))).toBe(LEADS);
    expect(await problem(removeAddress(db, analyst, "bank-a.example"))).toBe(LEADS);
    expect(await problem(removeAddress(db, lead, "nowhere.example"))).toContain("does not exist");
  });
});

describe("the portfolio", () => {
  const forward = (ref: string, who: string) => ({
    from: `Officer <officer@${who}>`,
    subject: "Fwd: Alert",
    body: `---------- Forwarded message ----------\nFrom: Bank A Alerts <alerts@bank-a.example>\nSubject: Alert\n\n${alertA({ ref, amount: "NGN 1,000.00", at: "02-Jan-2027 09:00" })}`,
  });
  it("changes its name and the address its own people write from", async () => {
    expect((await send(forward("TXN420", "cedar-capital.example"))).counts).toMatchObject({ posted: 0, held: 1 });
    const mine = await makeWorkspace(db, lead, { name: "Mine" });
    expect(await changePortfolio(db, lead, { name: "Cedar Capital", domain: "team@cedar-capital.example" })).toEqual({
      name: "Cedar Capital",
      read: 1,
    });
    expect(await refs()).toEqual(["TXN420"]);
    // From the older address, a forwarded alert now waits for a person.
    expect((await send(forward("TXN421", "bas-finance.example"))).counts).toMatchObject({ posted: 0, held: 1 });
    expect((await viewerIn(db, lead.userId))!.institution).toBe("Cedar Capital");
    expect(await portfolioHere(db, (await viewerIn(db, lead.userId, mine))!)).toEqual({
      name: "Mine",
      domain: "cedar-capital.example",
    });
  });

  it("only changes the name of one that somebody made for themselves", async () => {
    const mine = (await viewerIn(db, lead.userId, await makeWorkspace(db, lead, { name: "Mine" })))!;
    await changePortfolio(db, mine, { name: "January", domain: "elsewhere.example" });
    expect(await portfolioHere(db, mine)).toEqual({ name: "January", domain: "bas-finance.example" });
    expect(await problem(changePortfolio(db, mine, { name: "bas finance" }))).toBe("name");
  });

  it("refuses a bank’s address, and people who are not leads", async () => {
    expect(await problem(changePortfolio(db, lead, { name: "BAS", domain: "bank-a.example" }))).toBe("domain");
    expect(await problem(changePortfolio(db, analyst, { name: "BAS", domain: "x.example" }))).toBe(LEADS);
    const [house] = await db.select().from(s.institutions).where(eq(s.institutions.id, lead.institutionId));
    expect(house.name).toBe("BAS Finance");
  });
});
