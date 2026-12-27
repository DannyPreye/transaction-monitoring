import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { readAlert } from "@/lib/banks/read";
import { bankCheck, totals } from "@/lib/ledger";
import { BadFile } from "@/lib/mail";
import { openTable, type AccountHere } from "@/lib/table";
import { moment } from "@/lib/time";
import { openAll } from "@/lib/upload";
import { cashNow } from "@/lib/words";
import type { Viewer } from "@/server/access";
import { booksFor } from "@/server/books";
import { addAccount } from "@/server/accounts";
import { completeHeld } from "@/server/held";
import { importMail } from "@/server/importing";
import { keepList, missingFrom, setUp } from "@/server/setup";
import { makeWorkspace, viewerIn } from "@/server/workspaces";
import { alertA, bytes, mailbox, world } from "./world";

const table = (...lines: string[]) => lines.join("\n");
/** What every row of a table was read as, in one line each. */
const said = (text: string, here?: AccountHere) =>
  openTable(text, here).emails.map((e) => {
    const r = readAlert(e, []),
      p = r.parts;
    return r.result === "held" || r.result === "notice"
      ? [r.result, r.why]
      : [
          p.bank,
          p.last4,
          p.kind,
          p.amount! / 100,
          moment(p.occurredAt!),
          p.made ? "made" : p.reference,
          p.balance === null ? null : p.balance / 100,
          p.about,
        ];
  });
const WANT = [
  ["Meridian Bank", "4821", "credit", 2_500_000, "4 Jan 2027", "M1", 7_500_000, "Invoice 77"],
  ["Meridian Bank", "4821", "debit", 1_200_000.5, "5 Jan 2027", "M2", 6_299_999.5, "Diesel"],
];

describe("tables of transactions", () => {
  it.each([
    [
      "with everything in columns",
      table(
        "Date,Company,Bank,Account,Type,Amount,Description,Reference,Balance",
        '04/01/2027,Cedar Mills,Meridian Bank,0123454821,Credit,"2,500,000.00",Invoice 77,M1,"7,500,000.00"',
        '05/01/2027,Cedar Mills,Meridian Bank,0123454821,Debit,"1,200,000.50",Diesel,M2,"6,299,999.50"',
      ),
    ],
    [
      "as another system writes it",
      table(
        "transaction_date;bank_name;account_number;direction;transaction_amount;narration;transaction_reference;balance_after_transaction".replace(
          "balance_after_transaction",
          "running_balance",
        ),
        "2027-01-04;Meridian Bank;****4821;CR;2500000;Invoice 77;M1;7500000",
        "2027-01-05;Meridian Bank;****4821;DR;1200000.5;Diesel;M2;6299999.50",
      ),
    ],
    [
      "as a statement, newest first, with money in and out in columns of their own",
      table(
        "Meridian Bank Plc,,,,,",
        "Account Name:,CEDAR MILLS LTD,,,,",
        "Account Number:,0123454821,,,,",
        "Bank:,Meridian Bank,,,,",
        "Period:,01-Jan-2027 to 31-Jan-2027,,,,",
        ",,,,,",
        "Trans Date,Reference,Narration,Debit (NGN),Credit (NGN),Balance (NGN)",
        '05-Jan-2027,M2,Diesel,"1,200,000.50",0.00,"6,299,999.50"',
        '04-Jan-2027,M1,Invoice 77,0.00,"2,500,000.00","7,500,000.00"',
        'Total,,,"1,200,000.50","2,500,000.00",',
      ),
    ],
    [
      "with a minus sign for money out",
      table(
        "Date\tBank\tAccount\tAmount\tDetails\tRef\tBalance",
        "04 Jan 2027\tMeridian Bank\t4821\t2,500,000.00\tInvoice 77\tM1\t7,500,000.00",
        "05 Jan 2027\tMeridian Bank\t4821\t-1,200,000.50\tDiesel\tM2\t6,299,999.50",
      ),
    ],
  ])("reads one %s", (_, text) => {
    const rows = said(text);
    expect(rows.sort((a, b) => String(a[5]).localeCompare(String(b[5])))).toEqual(WANT);
  });

  it("reads one that only has the payments, when its account is known", () =>
    expect(
      said(
        table(
          "Date,Description,Reference,Money out,Money in,Balance",
          '04/01/2027,Invoice 77,M1,,"2,500,000.00","7,500,000.00"',
          '05/01/2027,Diesel,M2,"1,200,000.50",,"6,299,999.50"',
        ),
        { company: "Cedar Mills", bank: "Meridian Bank", last4: "4821" },
      ),
    ).toEqual(WANT));

  it("takes the month first when the whole column does", () => {
    const at = (...days: string[]) =>
      said(table("Date,Bank,Account,Type,Amount,Reference", ...days.map((d, i) => `${d},M,4821,Debit,5.00,R${i}`))).map(
        (r) => r[4],
      );
    expect(at("12/05/2026", "12/25/2026")).toEqual(["5 Dec 2026", "25 Dec 2026"]);
    expect(at("05/12/2026", "25/12/2026")).toEqual(["5 Dec 2026", "25 Dec 2026"]);
    // Nothing settles it but the order of the rows.
    expect(at("01/11/2026", "01/12/2026", "02/03/2026")).toEqual(["11 Jan 2026", "12 Jan 2026", "3 Feb 2026"]);
    expect(at("01/02/2026", "03/02/2026", "02/03/2026")).toEqual(["1 Feb 2026", "3 Feb 2026", "2 Mar 2026"]);
  });
  it("keeps the time when there is a column for it", () =>
    expect(
      said(table("Date,Time,Bank,Account,Type,Amount,Reference", "05/01/2027,14:20,M,4821,Debit,5.00,R1"))[0][4],
    ).toBe("5 Jan 2027, 14:20"));

  it("says what a table lacks, in words", () => {
    const wrong = (...lines: string[]) => {
      try {
        openTable(table(...lines));
      } catch (e) {
        return e instanceof BadFile ? e.message : String(e);
      }
      return "opened";
    };
    expect(wrong("Date,Type,Amount,Reference", "05/01/2027,Debit,5.00,R1")).toMatch(
      /which account or which bank.*called Account and one called Bank/,
    );
    expect(wrong("Date,Bank,Account,Amount,Reference", "05/01/2027,M,4821,5.00,R1")).toMatch(
      /whether money came in or went out/,
    );
    expect(wrong("Date,Bank,Account,Type,Amount")).toMatch(/no rows/);
  });
  it("holds a row that is not clear, and never guesses", () => {
    const row = (cells: string) => said(table("Date,Bank,Account,Type,Amount,Reference,Status", cells))[0];
    expect(row("05/01/2027,M,4821,Debit,,R1,")).toEqual(["held", "It does not give an amount."]);
    expect(row("soon,M,4821,Debit,5.00,R1,")).toEqual(["held", "Its date and time read “soon”."]);
    expect(row("05/01/2027,M,4821,Debit,USD 5.00,R1,")[1]).toMatch(/Only naira/);
    expect(row("05/01/2027,M,48,Debit,5.00,R1,")[1]).toMatch(/account number reads “48”/);
    expect(row("05/01/2027,,4821,Debit,5.00,R1,")[1]).toBe("It does not name its bank.");
    expect(
      readAlert(
        openTable(table("Date,Bank,Account,Type,Amount,Reference,Status", "05/01/2027,M,4821,Debit,5.00,R1,Failed"))
          .emails[0],
        [],
      ),
    ).toMatchObject({ result: "failed" });
  });
});

describe("a table loaded into an empty portfolio", () => {
  let db: Db, lead: Viewer, v: Viewer;
  beforeAll(async () => {
    ({ db, lead } = await world());
    v = (await viewerIn(db, lead.userId, await makeWorkspace(db, lead, { name: "Tables" })))!;
  });
  const bring = async (text: string, here?: AccountHere) => {
    const { mail, listed } = await openAll([{ name: "july.csv", bytes: bytes(text) }], here);
    await keepList(db, v, listed);
    return importMail(db, v, mail[0]);
  };
  const STATEMENT = table(
    "Date,Company,Bank,Account,Description,Debit,Credit,Balance",
    // Newest first, and two payments on one day that only the balance tells apart.
    '06/01/2027,Cedar Mills,Meridian Bank,4821,Airtime,"1,000.00",,"6,498,000.00"',
    '06/01/2027,Cedar Mills,Meridian Bank,4821,Airtime,"1,000.00",,"6,499,000.00"',
    '05/01/2027,Cedar Mills,Meridian Bank,4821,Diesel,"1,000,000.00",,"6,500,000.00"',
    '04/01/2027,Cedar Mills,Meridian Bank,4821,Invoice 77,,"2,500,000.00","7,500,000.00"',
  );
  it("asks whose account it is, filled in from the table", async () => {
    expect((await bring(STATEMENT)).counts).toMatchObject({ posted: 0, held: 4 });
    const { senders, accounts } = await missingFrom(db, v);
    expect(senders).toEqual([]);
    expect(accounts).toMatchObject([
      {
        bank: "Meridian Bank",
        domain: null,
        last4: "4821",
        transactions: 4,
        moneyIn: 2_500_000_00,
        moneyOut: 1_002_000_00,
        listed: { company: "Cedar Mills" },
        worked: { opening: 5_000_000_00, day: "2027-01-04", fits: 4, given: 4 },
      },
    ]);
    await setUp(db, v, {
      accounts: {
        0: {
          bank: "Meridian Bank",
          last4: "4821",
          company: "Cedar Mills",
          opening: "5,000,000",
          openedOn: "2027-01-04",
          floor: "6,499,500",
          large: "900,000",
        },
      },
    });
    const [b] = await booksFor(db, v);
    expect([b.entries.length, cashNow(b), totals(b.entries).moneyOut]).toEqual([4, 6_498_000_00, 1_002_000_00]);
    // In the order of the statement, so every balance agrees.
    expect(bankCheck(b.entries)).toMatchObject({ given: 4, agree: 4 });
    const alerts = await db.select().from(s.alerts).where(eq(s.alerts.companyId, b.id));
    expect(alerts.map((a) => a.rule)).toEqual(expect.arrayContaining(["low-balance", "large-payment"]));
  });
  it("changes nothing when it is loaded again, or overlaps with another one", async () => {
    expect((await bring(STATEMENT)).counts).toMatchObject({ posted: 0, repeat: 4 });
    const next = await bring(
      table(
        "Date,Bank,Account,Description,Debit,Credit,Balance",
        '06/01/2027,Meridian Bank,4821,Airtime,"1,000.00",,"6,498,000.00"',
        '07/01/2027,Meridian Bank,4821,Rent,"98,000.00",,"6,400,000.00"',
      ),
    );
    expect(next.counts).toMatchObject({ posted: 1, copy: 1 });
    expect(cashNow((await booksFor(db, v))[0])).toBe(6_400_000_00);
  });
  it("asks a person about two rows that nothing tells apart", async () => {
    const twice = table(
      "Date,Bank,Account,Type,Amount,Description",
      "08/01/2027,Meridian Bank,4821,Debit,500.00,Bank charge",
      "08/01/2027,Meridian Bank,4821,Debit,500.00,Bank charge",
    );
    expect((await bring(twice)).counts).toMatchObject({ posted: 1, held: 1 });
    expect((await bring(twice)).counts).toMatchObject({ posted: 0, repeat: 2 });
    const [e] = (await db.select().from(s.emails).where(eq(s.emails.institutionId, v.institutionId))).filter(
      (x) => x.result === "held",
    );
    expect(e.why).toMatch(/same in every way/);
    const [a] = await db.select().from(s.accounts).where(eq(s.accounts.institutionId, v.institutionId));
    await completeHeld(db, v, e.id, { accountId: a.id, reference: "charge-2", why: "Both are on the statement." });
    expect(cashNow((await booksFor(db, v))[0])).toBe(6_399_000_00);
  });
  it("counts a payment once when both its email and the statement have it", async () => {
    await db
      .insert(s.banks)
      .values({ institutionId: v.institutionId, domain: "meridian.example", bank: "Meridian Bank" });
    const mail = mailbox({
      from: "Meridian Bank <alerts@meridian.example>",
      sent: "2027-01-09T09:16:00Z",
      body: alertA({ ref: "M-90", amount: "NGN 99,000.00", at: "09-Jan-2027 10:15", acct: "4821" }),
    });
    expect((await importMail(db, v, (await openAll([{ name: "a.mbox", bytes: mail }])).mail[0])).counts.posted).toBe(1);
    // The statement only gives the day.
    const r = await bring(
      table("Date,Bank,Account,Type,Amount,Reference", '09/01/2027,Meridian Bank,4821,DR,"99,000.00",M-90'),
    );
    expect(r.counts).toMatchObject({ copy: 1, posted: 0 });
    expect(cashNow((await booksFor(db, v))[0])).toBe(6_300_000_00);
  });
  it("cannot be imitated by an email", async () => {
    const mail = mailbox({
      from: "Meridian Bank",
      body: "Bank: Meridian Bank\nAccount: 4821\nDate: 10/01/2027\nType: Credit\nAmount: 9,000,000.00\nReference: X1",
    });
    const { counts } = await importMail(db, v, (await openAll([{ name: "a.mbox", bytes: mail }])).mail[0]);
    expect(counts.posted).toBe(0);
  });
  it("fills a new company from its own page, where nobody has to name the account again", async () => {
    await addAccount(db, v, {
      companyId: "new",
      companyName: "Lantern Pharmacy",
      bank: "new",
      bankName: "Harbour Bank",
      last4: "7719",
      opening: "1,000,000",
      openedOn: "2027-01-01",
    });
    const r = await bring(
      table("Date,Description,Debit,Credit", '02/01/2027,Sales,,"250,000.00"', '03/01/2027,Rent,"90,000.00",'),
      { company: "Lantern Pharmacy", bank: "Harbour Bank", last4: "7719" },
    );
    expect(r.counts).toMatchObject({ posted: 2 });
    expect(cashNow((await booksFor(db, v)).find((b) => b.name === "Lantern Pharmacy")!)).toBe(1_160_000_00);
  });
});
