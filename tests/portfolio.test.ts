import { readFileSync } from "node:fs";
import { strToU8, zipSync } from "fflate";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { openingFrom } from "@/lib/opening";
import { readList } from "@/lib/registry";
import { unpack } from "@/lib/stored";
import { openAll } from "@/lib/upload";
import type { Viewer } from "@/server/access";
import { earlier } from "@/server/ai/ask";
import { notABank } from "@/server/banks";
import { booksFor } from "@/server/books";
import { addAccount } from "@/server/accounts";
import { importMail } from "@/server/importing";
import { keepList, likelyName, missingFrom, nested, setUp } from "@/server/setup";
import { deleteWorkspace, makeWorkspace, MOST_WORKSPACES, viewerIn, workspacesFor } from "@/server/workspaces";
import { alertA, CSV, file, hasDataset, mailbox, MBOX, snapshot, world } from "./world";

const README = "dataset/README.txt";
const C = "Bank C Alerts <alerts@bank-c.example>";
/** An alert from a bank the app has never heard of. */
const alertC = (o: {
  ref: string;
  amount: string;
  at: string;
  in?: boolean;
  acct?: string;
  about?: string;
  bal?: string;
}) =>
  [
    `Acct No: 00****${o.acct ?? "4821"}`,
    `Txn Type: ${o.in ? "Credit" : "Debit"}`,
    `Amt: ₦${o.amount}`,
    `Txn Date: ${o.at}`,
    `Desc: ${o.about ?? "Diesel for generator"}`,
    `Ref No: ${o.ref}`,
    ...(o.bal ? [`Avail Bal: ₦${o.bal}`] : []),
  ].join("\n");
const LIST = `ACCOUNTS (opening of 4 January 2027)

Company            Bank      Account suffix    Opening NGN     Liquidity floor    Large outgoing transfer
Delta Foods        Bank C    4821              6,000,000       1,500,000          3,000,000
Orion Textiles     Bank C    7730              9,250,000       2,000,000          4,000,000
`;
const threeMails = [
  {
    from: C,
    body: alertC({
      ref: "C-1",
      amount: "2,000,000.00",
      at: "04/01/2027 09:10 AM",
      in: true,
      about: "Payment from Shoprite Nigeria Ltd",
      bal: "8,000,000.00",
    }),
  },
  { from: C, body: alertC({ ref: "C-2", amount: "3,500,000.00", at: "04/01/2027 11:30 AM", bal: "4,500,000.00" }) },
  { from: C, body: alertC({ ref: "C-3", amount: "3,400,000.00", at: "05/01/2027 02:15 PM", bal: "1,100,000.00" }) },
  {
    from: C,
    body: alertC({ ref: "C-9", amount: "250,000.00", at: "05/01/2027 03:00 PM", acct: "7730", bal: "9,000,000.00" }),
  },
].map((m, i) => ({ ...m, id: `c-${i}@x`, sent: `2027-01-05T1${i}:00:00Z` }));

describe("the files Ark supplied", () => {
  it.skipIf(!hasDataset)("open as they came: one ZIP with the emails twice and a README", async () => {
    const zip = zipSync({
        "Ark/README.txt": new Uint8Array(readFileSync(README)),
        "Ark/transaction_alerts.mbox": file(MBOX),
        "Ark/transaction_alerts_raw.csv": file(CSV),
      }),
      { mail, listed } = await openAll([{ name: "Ark_Capital_Stage_2.zip", bytes: zip }]);
    expect(mail.map((m) => [m.name, m.file.emails.length])).toEqual([
      ["transaction_alerts.mbox", 200],
      ["transaction_alerts_raw.csv", 200],
    ]);
    expect(listed).toEqual([
      {
        company: "Alpha Commodities",
        bank: "Bank A",
        last4: "1234",
        opening: 8e8,
        openedOn: "2026-12-21",
        floor: 2e8,
        large: 5e8,
      },
      {
        company: "Horizon Trading",
        bank: "Bank B",
        last4: "5678",
        opening: 15e8,
        openedOn: "2026-12-21",
        floor: 5e8,
        large: 10e8,
      },
    ]);
  });
  it.skipIf(!hasDataset)("give the same books from an empty workspace, set up from the README", async () => {
    const { db, lead } = await world(),
      id = await makeWorkspace(db, lead, { name: "From nothing" }),
      v = (await viewerIn(db, lead.userId, id))!;
    const { listed } = await openAll([{ name: "README.txt", bytes: new Uint8Array(readFileSync(README)) }]);
    await keepList(db, v, listed);
    const [mail] = (await openAll([{ name: "a.mbox", bytes: file(MBOX) }])).mail,
      before = await importMail(db, v, mail);
    // Nobody has said whose accounts these are, so nothing is recorded yet.
    expect(before.counts).toMatchObject({ posted: 0, failed: 0, notice: 2 });
    const { accounts, senders } = await missingFrom(db, v);
    // Both banks are new here, like any other.
    expect(senders.map((x) => [x.domain, x.name, x.noRefs])).toEqual([
      ["bank-a.example", "Bank A", false],
      ["bank-b.example", "Bank B", false],
    ]);
    const nameOf = (domain: string | null) => senders.find((x) => x.domain === domain)?.name;
    expect(
      accounts.map((a) => [nameOf(a.domain), a.last4, a.listed?.company ?? null, a.worked?.opening ?? null]),
    ).toEqual([
      ["Bank A", "1234", "Alpha Commodities", 8e8],
      ["Bank B", "5678", "Horizon Trading", 15e8],
      ["Bank A", "9999", null, null],
      ["Bank B", "7777", null, null],
    ]);
    await setUp(db, v, {
      senders: Object.fromEntries(senders.map((x, i) => [i, { domain: x.domain, name: x.name }])),
      accounts: Object.fromEntries(
        accounts.slice(0, 2).map((a, i) => [
          i,
          {
            domain: a.domain,
            last4: a.last4,
            company: a.listed!.company,
            opening: String(a.listed!.opening! / 100),
            openedOn: a.listed!.openedOn,
            floor: String(a.listed!.floor! / 100),
            large: String(a.listed!.large! / 100),
          },
        ]),
      ),
    });
    // The same as the portfolio that had its accounts from the start, down to every balance and alert.
    await importMail(db, lead, mail);
    const [mine, theirs] = [await snapshot(db, v), await snapshot(db, lead)];
    expect(mine.companies).toEqual(theirs.companies);
    expect(mine.alerts).toEqual(theirs.alerts);
    expect(mine.companies.map((c) => c.entries.at(-1)!.at(-1))).toEqual([265_500_000, 1_488_000_000]);
  });
});

describe("a list of accounts", () => {
  it("is read by its headings, however the table is written", () => {
    const want = [
      {
        company: "Delta Foods",
        bank: "Bank C",
        last4: "4821",
        opening: 6e8,
        openedOn: "2027-01-04",
        floor: 1.5e8,
        large: 3e8,
      },
      {
        company: "Orion Textiles",
        bank: "Bank C",
        last4: "7730",
        opening: 9.25e8,
        openedOn: "2027-01-04",
        floor: 2e8,
        large: 4e8,
      },
    ];
    expect(readList(LIST)).toEqual(want);
    expect(
      readList(
        'Company,Bank,Account number,Opening balance,Opening date,Minimum balance,Large payment\nDelta Foods,Bank C,0012344821,6000000,2027-01-04,1500000,3000000\nOrion Textiles,Bank C,0099997730,"9,250,000",04-Jan-2027,2000000,4000000',
      ),
    ).toEqual(want);
    expect(
      readList(
        "As at 4 January 2027\n| Company | Bank | Account | Opening (NGN) | Minimum | Largest payment |\n|---|---|---|---|---|---|\n| Delta Foods | Bank C | ****4821 | ₦6,000,000 | ₦1,500,000 | ₦3,000,000 |\n| Orion Textiles | Bank C | ****7730 | ₦9,250,000 | ₦2,000,000 | ₦4,000,000 |\n\nNotes follow.",
      ),
    ).toEqual(want);
  });
  it("leaves out what it does not say, and is not found in ordinary text", () => {
    expect(readList("Company, Bank, Account, Opening\nDelta Foods, Bank C, 4821, unknown")).toEqual([
      {
        company: "Delta Foods",
        bank: "Bank C",
        last4: "4821",
        opening: null,
        openedOn: null,
        floor: null,
        large: null,
      },
    ]);
    expect(readList("Dear all,\nThe company opened a bank account with a large opening balance.\nThanks")).toEqual([]);
    expect(readList("")).toEqual([]);
  });
});

describe("files", () => {
  const eml = (n: number) => ({
    name: `${n}.eml`,
    bytes: strToU8(
      `From: ${C}\nSubject: Alert ${n}\nDate: Tue, 05 Jan 2027 10:0${n}:00 +0100\n\n${threeMails[n].body}`,
    ),
  });
  it("makes one import of single emails, chosen together or in a ZIP", async () => {
    const together = await openAll([eml(0), eml(1), eml(2)]);
    expect(together.mail.map((m) => [m.name, m.file.emails.map((e) => e.position)])).toEqual([["3 emails", [1, 2, 3]]]);
    const zip = zipSync(Object.fromEntries([0, 1].map((n) => [eml(n).name, eml(n).bytes])));
    expect(
      (await openAll([{ name: "alerts.zip", bytes: zip }])).mail.map((m) => [m.name, m.file.emails.length]),
    ).toEqual([["alerts.zip", 2]]);
  });
  it("says what is wrong with a file, and imports none of them", async () => {
    const no = (files: Parameters<typeof openAll>[0]) => expect(openAll(files)).rejects;
    await no([
      { name: "photos.zip", bytes: zipSync({ "a.jpg": strToU8("x"), "notes.txt": strToU8("hello") }) },
    ]).toThrow("There are no transactions in photos.zip");
    await no([
      {
        name: "book.xlsx",
        bytes: zipSync({ "[Content_Types].xml": strToU8("<x/>"), "xl/workbook.xml": strToU8("<x/>") }),
      },
    ]).toThrow("is an Excel or Word file");
    await no([{ name: "bad.zip", bytes: new Uint8Array([0x50, 0x4b, 3, 4, 9, 9, 9]) }]).toThrow("damaged");
    await no([eml(0), { name: "cv.pdf", bytes: strToU8("%PDF-1.7") }]).toThrow(/^cv\.pdf: .*Nothing was imported\.$/);
  });
  it("refuses a ZIP that unpacks to far more than it says it should", async () => {
    const bomb = zipSync({ "a.mbox": new Uint8Array(17 * 1024 * 1024) }, { level: 9 });
    expect(bomb.length).toBeLessThan(100_000);
    await expect(openAll([{ name: "bomb.zip", bytes: bomb }])).rejects.toThrow("more than 16 MB");
  });
});

describe("another portfolio", () => {
  let db: Db, lead: Viewer, analyst: Viewer, other: Viewer, v: Viewer;
  beforeAll(async () => {
    ({ db, lead, analyst, other } = await world());
    await importMail(
      db,
      lead,
      (
        await openAll([
          {
            name: "a",
            bytes: mailbox({ body: alertA({ ref: "TXN1", amount: "NGN 500,000.00", at: "22-Dec-2026 10:00" }) }),
          },
        ])
      ).mail[0],
    );
    v = (await viewerIn(db, lead.userId, await makeWorkspace(db, lead, { name: "Delta portfolio" })))!;
  });
  const bring = async (...mails: Parameters<typeof mailbox>) =>
    importMail(db, v, (await openAll([{ name: "c.mbox", bytes: mailbox(...mails) }])).mail[0]);

  it("starts empty, and only its maker can open it", async () => {
    expect(v).toMatchObject({ institution: "Delta portfolio", role: "lead", own: true });
    expect(await booksFor(db, v)).toEqual([]);
    for (const x of [analyst, other]) {
      expect((await viewerIn(db, x.userId, v.institutionId))!.institutionId).toBe(x.institutionId);
      expect((await workspacesFor(db, x)).map((w) => w.own)).toEqual([false]);
      await expect(deleteWorkspace(db, x, v.institutionId)).rejects.toThrow("does not exist");
    }
    await expect(makeWorkspace(db, analyst, { name: "Mine" })).rejects.toThrow("Only a monitoring lead");
    // A forged or old cookie leads home.
    for (const wanted of [other.institutionId, "nonsense", crypto.randomUUID(), undefined])
      expect((await viewerIn(db, lead.userId, wanted))!.institutionId).toBe(lead.institutionId);
    await expect(deleteWorkspace(db, lead, lead.institutionId)).rejects.toThrow("does not exist");
  });
  it("records nothing from a bank nobody has confirmed, and says what is missing", async () => {
    const { counts } = await bring(...threeMails);
    expect(counts).toMatchObject({ posted: 0, held: 4 });
    const { senders, accounts } = await missingFrom(db, v);
    expect(senders).toEqual([
      {
        domain: "bank-c.example",
        address: "alerts@bank-c.example",
        name: "Bank C",
        emails: 4,
        refused: null,
        noRefs: false,
        waits: null,
      },
    ]);
    expect(
      accounts.map(({ domain, last4, emails, moneyIn, moneyOut, worked }) => ({
        domain,
        last4,
        emails,
        moneyIn,
        moneyOut,
        worked,
      })),
    ).toEqual([
      {
        domain: "bank-c.example",
        last4: "4821",
        emails: 3,
        moneyIn: 2e8,
        moneyOut: 6.9e8,
        worked: { opening: 6e8, day: "2027-01-04", after: "C-1", fits: 3, given: 3 },
      },
      {
        domain: "bank-c.example",
        last4: "7730",
        emails: 1,
        moneyIn: 0,
        moneyOut: 2.5e7,
        worked: { opening: 9.25e8, day: "2027-01-05", after: "C-9", fits: 1, given: 1 },
      },
    ]);
  });
  it("fills the form from the list, and adds it all in one step", async () => {
    await keepList(db, v, readList(LIST));
    const { accounts, senders } = await missingFrom(db, v);
    expect(accounts.map((a) => a.listed?.company)).toEqual(["Delta Foods", "Orion Textiles"]);
    const form = nested({
      "senders.0.domain": senders[0].domain,
      "senders.0.name": "Bank C",
      "accounts.0.domain": "bank-c.example",
      "accounts.0.last4": "4821",
      "accounts.0.company": "Delta Foods",
      "accounts.0.opening": "6,000,000",
      "accounts.0.openedOn": "2027-01-04",
      "accounts.0.floor": "1,500,000",
      "accounts.0.large": "3,000,000",
      "accounts.1.domain": "bank-c.example",
      "accounts.1.last4": "7730",
      "accounts.1.company": "Orion Textiles",
      "accounts.1.opening": "9,250,000",
      "accounts.1.openedOn": "2027-01-04",
      "accounts.1.floor": "",
      "accounts.1.large": "",
      "__proto__.polluted": "yes",
    });
    expect({}).not.toHaveProperty("polluted");
    await expect(
      setUp(db, v, nested({ "accounts.0.last4": "4821", "accounts.0.domain": "bank-c.example" })),
    ).rejects.toThrow();
    await expect(setUp(db, v, {})).rejects.toThrow("Tick at least one");
    await expect(setUp(db, analyst, form)).rejects.toThrow("Only a monitoring lead");
    expect(await setUp(db, v, form)).toEqual({ accounts: 2, companies: 2, read: 4 });
    const [delta, orion] = await booksFor(db, v);
    expect(delta).toMatchObject({
      name: "Delta Foods",
      accounts: [{ bank: "Bank C", last4: "4821" }],
      limits: { floor: 1.5e8, large: 3e8 },
    });
    expect(delta.entries.map((e) => [e.reference, e.kind, e.amount, e.estimate, e.reported, e.party])).toEqual([
      ["C-1", "credit", 2e8, 8e8, 8e8, "Shoprite Nigeria Ltd"],
      ["C-2", "debit", 3.5e8, 4.5e8, 4.5e8, null],
      ["C-3", "debit", 3.4e8, 1.1e8, 1.1e8, null],
    ]);
    expect(orion.entries.at(-1)!.total).toBe(9e8);
    const rules = async (company: string) =>
      (await db.select().from(s.alerts).where(eq(s.alerts.companyId, company))).map((a) => a.rule).sort();
    expect(await rules(delta.id)).toEqual(["large-payment", "large-payment", "low-balance"]);
    // With no limits set, a payment is not "over the limit of ₦0".
    expect(await rules(orion.id)).toEqual([]);
    expect(await missingFrom(db, v)).toEqual({ senders: [], accounts: [] });
  });
  it("then reads that bank by itself, and keeps an impostor out", async () => {
    const { counts } = await bring(
      {
        id: "later",
        from: C,
        sent: "2027-01-06T10:00:00Z",
        body: alertC({ ref: "C-4", amount: "900,000.00", at: "06/01/2027 09:00 AM", in: true, bal: "2,000,000.00" }),
      },
      {
        id: "fake",
        from: "Bank C <alerts@bank-c-secure.example>",
        sent: "2027-01-06T11:00:00Z",
        body: alertC({ ref: "C-5", amount: "9,000,000.00", at: "06/01/2027 10:00 AM", in: true }),
      },
      ...threeMails,
    );
    expect(counts).toMatchObject({ posted: 1, held: 1, repeat: 4 });
    const { accounts } = await missingFrom(db, v);
    expect(accounts).toMatchObject([
      { last4: "4821", domain: "bank-c-secure.example", twin: { company: "Delta Foods", bank: "Bank C" } },
    ]);
  });
  it("cannot be told that anyone's mailbox is a bank, nor that one bank is another", async () => {
    expect(notABank("gmail.com", "bas-finance.example")).toMatch(/Anyone can have an address/);
    expect(notABank("yahoo.co.uk", "bas-finance.example")).toMatch(/Anyone/);
    expect(notABank("mail.bas-finance.example", "bas-finance.example")).toMatch(/your own organisation/);
    expect(notABank("bank-c.example", "bas-finance.example")).toBeNull();
    const base = {
      companyId: "new",
      companyName: "Vega",
      last4: "1111",
      opening: "0",
      openedOn: "2027-01-04",
      bank: "new",
    };
    await expect(addAccount(db, v, { ...base, bankName: "Bank D", bankFrom: "alerts@gmail.com" })).rejects.toThrow(
      "Anyone can have",
    );
    await expect(addAccount(db, v, { ...base, bankName: "Bank D", bankFrom: "x@bank-c.example" })).rejects.toThrow(
      "already count as Bank C's",
    );
    await expect(addAccount(db, v, { ...base, bankName: "", bankFrom: "nonsense" })).rejects.toThrow();
    // Bank A in another spelling is Bank A, so its own layout is used for the new address.
    await addAccount(db, v, { ...base, bankName: "BANK  A", bankFrom: "alerts@bank-a-lagos.example" });
    await bring({
      id: "lagos",
      from: "alerts@bank-a-lagos.example",
      sent: "2027-01-06T12:00:00Z",
      body: alertA({ ref: "L1", amount: "NGN 700.00", at: "06-Jan-2027 09:00", acct: "1111", kind: "CREDIT" }),
    });
    expect((await booksFor(db, v)).find((b) => b.name === "Vega")!.entries).toMatchObject([
      { reference: "L1", amount: 70_000 },
    ]);
  });
  it("leaves the first portfolio exactly as it was", async () => {
    const books = await booksFor(db, lead);
    expect(books.map((b) => [b.name, b.entries.length])).toEqual([
      ["Alpha Commodities", 1],
      ["Horizon Trading", 0],
    ]);
    // Bank C was added in the other workspace only.
    const r = await importMail(db, lead, (await openAll([{ name: "c", bytes: mailbox(threeMails[0]) }])).mail[0]);
    expect(r.counts).toMatchObject({ posted: 0, held: 1 });
    const [e] = await db
      .select()
      .from(s.emails)
      .where(eq(s.emails.institutionId, lead.institutionId))
      .limit(5)
      .then((l) => l.filter((x) => x.result === "held"));
    expect(unpack(e.parts).bank).toBeNull();
  });
  it("keeps questions with the companies they were about, and deletes a workspace whole", async () => {
    const [mine] = await booksFor(db, v),
      [alpha] = await booksFor(db, lead);
    for (const [scope, n] of [
      [mine.id, 30],
      [alpha.id, 1],
    ] as const)
      for (let i = 0; i < n; i++)
        await db.insert(s.questions).values({
          userId: lead.userId,
          question: `About ${scope} ${i}`,
          answer: "x",
          refs: [],
          steps: [],
          scope: [scope],
          removed: 0,
        });
    // Thirty newer ones from the other workspace do not push it out.
    expect(await earlier(db, lead, await booksFor(db, lead))).toHaveLength(1);
    await deleteWorkspace(db, lead, v.institutionId);
    expect((await workspacesFor(db, lead)).map((w) => w.name)).toEqual(["BAS Finance"]);
    expect((await viewerIn(db, lead.userId, v.institutionId))!.institutionId).toBe(lead.institutionId);
    expect(await db.select().from(s.questions)).toHaveLength(1);
    expect((await booksFor(db, lead)).map((b) => b.entries.length)).toEqual([1, 0]);
    for (const t of [s.banks, s.imports, s.emails, s.companies] as const)
      expect(await db.select().from(t).where(eq(t.institutionId, v.institutionId))).toEqual([]);
  });
  it("has a limit on how many one person can make", async () => {
    await expect(makeWorkspace(db, lead, { name: "x" })).rejects.toThrow();
    for (let i = 0; i < MOST_WORKSPACES; i++) await makeWorkspace(db, lead, { name: `Test ${i}` });
    await expect(makeWorkspace(db, lead, { name: "One more" })).rejects.toThrow("Delete one");
    await expect(makeWorkspace(db, lead, { name: "test 3" })).rejects.toThrow("already have a portfolio");
  });
});

describe("working out an opening balance", () => {
  const part = (
    reference: string,
    kind: "credit" | "debit",
    amount: number,
    minute: number,
    balance: number | null,
  ) => ({
    bank: "x",
    last4: "1",
    kind,
    amount,
    occurredAt: new Date(Date.UTC(2027, 0, 4, 9, minute)),
    reference,
    about: null,
    party: null,
    balance,
  });
  it("goes back from the first balance the bank printed, and says how well it fits", () => {
    expect(
      openingFrom([
        part("A2", "debit", 300, 2, 1_200),
        part("A1", "credit", 500, 1, null),
        part("A3", "credit", 100, 3, 1_300),
        part("A4", "credit", 100, 4, 9),
      ]),
    ).toEqual({ opening: 1_000, day: "2027-01-04", after: "A2", fits: 2, given: 3 });
    expect(openingFrom([part("A1", "credit", 500, 1, null)])).toBeNull();
    expect(openingFrom([])).toBeNull();
  });
  it("guesses a bank's name from its sender", () => {
    expect(
      [
        C,
        '"First City Notifications" <a@b.c>',
        "GTBank e-Alert <x@y.z>",
        "alerts@bank.com",
        "Zenith Bank Customer Care <a@b.c>",
      ].map(likelyName),
    ).toEqual(["Bank C", "First City", "GTBank", "", "Zenith Bank"]);
  });
});
