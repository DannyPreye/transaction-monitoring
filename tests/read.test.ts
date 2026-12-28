import { describe, expect, it } from "vitest";
import { partyIn, readAlert, roleIn, turnOf } from "@/lib/banks/read";
import { shortName } from "@/lib/words";
import { htmlToText, insideForward, openFile } from "@/lib/mail";
import { naira, nairaShort, parseAmount, parseBalance } from "@/lib/money";
import { dayOf, daysBetween, moment, parseBankTime, readTime, span } from "@/lib/time";
import { BANKS } from "./world";

const A = "Bank A Alerts <alerts@bank-a.example>",
  B = "Bank B Alerts <notifications@bank-b.example>";
const alertA = (over: Record<string, string | null> = {}) =>
  Object.entries({
    Account: "******1234",
    "Transaction Type": "DEBIT",
    Amount: "NGN 3,400,000.00",
    "Transaction Date": "29-Dec-2026 12:30 WAT",
    Narration: "Transfer to XYZ Suppliers",
    Reference: "TXN900",
    ...over,
  })
    .filter(([, v]) => v !== null)
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");
const read = (body: string, from = A, subject = "Bank A Alert", html = false, sentAt: Date | null = null) =>
  readAlert({ from, subject, html, body, sentAt }, BANKS);

describe("money", () => {
  it.each([
    ["NGN 3,400,000.00", 340_000_000],
    ["₦4,590,000.00", 459_000_000],
    ["N 500", 50_000],
    ["3400000.5", 340_000_050],
    ["1,250.75 NGN", 125_075],
    ["NGN\u00a01,000.00", 100_000],
  ])("reads %s", (said, kobo) => expect(parseAmount(said)).toEqual({ ok: true, kobo }));
  it.each([
    "unavailable",
    "amount unreadable",
    "3,40,000",
    "3.400.000,00",
    "NGN 3.4m",
    "NGN 1,000.005",
    "",
    "1e6",
    "NGN 12,34",
  ])("refuses %j", (said) => expect(parseAmount(said)).toEqual({ ok: false, why: "unreadable" }));
  it("refuses other currencies, zero and negative amounts", () => {
    expect(parseAmount("USD 5,000.00")).toEqual({ ok: false, why: "currency" });
    expect(parseAmount("$5,000.00")).toEqual({ ok: false, why: "currency" });
    expect(parseAmount("NGN 0.00")).toEqual({ ok: false, why: "not-positive" });
    expect(parseAmount("NGN -500.00")).toEqual({ ok: false, why: "not-positive" });
  });
  it("refuses amounts too large to be one payment, or to add up exactly", () => {
    expect(parseAmount("NGN 1,000,000,000,000.00")).toEqual({ ok: true, kobo: 1e14 });
    expect(parseAmount("NGN 1,000,000,000,000.01")).toEqual({ ok: false, why: "too-large" });
    expect(parseAmount("9".repeat(400))).toEqual({ ok: false, why: "too-large" });
  });
  it("reads an overdrawn balance", () => {
    expect(parseBalance("NGN -500.00")).toEqual({ ok: true, kobo: -50_000 });
    expect(parseBalance("-NGN 500.00")).toEqual({ ok: true, kobo: -50_000 });
    expect(parseBalance("NGN 500.00 DR")).toEqual({ ok: true, kobo: -50_000 });
    expect(parseBalance("NGN 500.00 CR")).toEqual({ ok: true, kobo: 50_000 });
  });
  it("writes naira the same way everywhere", () => {
    expect(naira(265_500_000)).toBe("₦2,655,000");
    expect(naira(-125_075)).toBe("−₦1,250.75");
    expect(nairaShort(23_860_000_000)).toBe("₦238.6m");
    expect(nairaShort(265_500_000)).toBe("₦2.66m");
    expect(nairaShort(39_500_000)).toBe("₦395k");
  });
});

describe("dates", () => {
  it("reads both banks' dates in Lagos time", () => {
    expect(parseBankTime("29-Dec-2026 12:30 WAT")?.toISOString()).toBe("2026-12-29T11:30:00.000Z");
    expect(parseBankTime("29/12/2026 01:35 PM WAT")?.toISOString()).toBe("2026-12-29T12:35:00.000Z");
    expect(parseBankTime("29/12/2026 12:05 AM WAT")?.toISOString()).toBe("2026-12-28T23:05:00.000Z");
    expect(parseBankTime("2026-12-29 13:35")?.toISOString()).toBe("2026-12-29T12:35:00.000Z");
    expect(parseBankTime("2026-12-29T13:35:00+01:00")?.toISOString()).toBe("2026-12-29T12:35:00.000Z");
    expect(parseBankTime("29 December 2026, 13:35 GMT")?.toISOString()).toBe("2026-12-29T13:35:00.000Z");
  });
  it("is day first: 03/01/2027 is 3 January", () => {
    expect(moment(parseBankTime("03/01/2027 09:00 AM WAT")!)).toBe("3 Jan 2027, 09:00");
  });
  it.each([
    "31/02/2026 09:00 AM WAT",
    "29-Dec-2026",
    "29-Dex-2026 10:00 WAT",
    "29-Dec-2026 25:00 WAT",
    "29-Dec-2026 10:00 XYZ",
    "yesterday",
  ])("refuses %s", (said) => expect(parseBankTime(said)).toBeNull());
  it("takes the month first only when nothing else is a real date, or fits when the email was sent", () => {
    expect(moment(parseBankTime("12/29/2026 09:00 AM WAT")!)).toBe("29 Dec 2026, 09:00");
    expect(moment(parseBankTime("01/03/2027 09:00", new Date("2027-01-03T08:05:00Z"))!)).toBe("3 Jan 2027, 09:00");
    expect(moment(parseBankTime("01/03/2027 09:00", new Date("2027-03-01T08:05:00Z"))!)).toBe("1 Mar 2027, 09:00");
  });
  it("knows a day without a time when it sees one", () => {
    expect(readTime("29-Dec-2026")).toEqual({ at: new Date("2026-12-28T23:00:00Z"), dayOnly: true });
    expect(moment(readTime("29-Dec-2026")!.at)).toBe("29 Dec 2026");
  });
  it("puts a late evening on the right Lagos day", () => {
    expect(dayOf(new Date("2026-12-28T23:05:00Z"))).toBe("2026-12-29");
    expect(daysBetween("2026-12-30", "2027-01-02")).toHaveLength(4);
    expect(span("2026-12-29T10:00:00Z", "2026-12-29T10:25:00Z")).toBe("25 minutes");
  });
});

describe("reading an alert", () => {
  it("reads Bank A", () => {
    const r = read(alertA({ "Available Balance": "NGN 1,435,000.00" }), A, "Bank A Debit Alert - Acct *1234");
    expect(r).toMatchObject({
      result: "alert",
      forwardedBy: null,
      parts: {
        bank: "Bank A",
        last4: "1234",
        kind: "debit",
        amount: 340_000_000,
        reference: "TXN900",
        party: "XYZ Suppliers",
        balance: 143_500_000,
      },
    });
  });
  it("reads Bank B, whose label says which way the money went", () => {
    const body =
      "A/c No: XXXX5678\nDeposit received: ₦1,800,000.00\nValue Date: 31/12/2026 08:05 AM WAT\nDescription: Global Trading Ltd\nTxn ID: HB900";
    expect(read(body, B, "Transaction Alert | CR | **5678")).toMatchObject({
      result: "alert",
      parts: {
        bank: "Bank B",
        last4: "5678",
        kind: "credit",
        amount: 180_000_000,
        reference: "HB900",
        party: "Global Trading Ltd",
        balance: null,
      },
    });
  });
  it("reads HTML, including tables and coded characters", () => {
    const rows =
      "<table><tr><td>A/c No</td><td>XXXX5678</td></tr><tr><td>Withdrawal posted</td><td>&#8358;1,000.00</td></tr><tr><td>Value Date</td><td>31/12/2026 08:05 AM WAT</td></tr><tr><td>Txn ID</td><td>HB901</td></tr></table>";
    expect(read(rows, B, "", true)).toMatchObject({ result: "alert", parts: { kind: "debit", amount: 100_000 } });
    expect(htmlToText("<p>Tom &amp; Co</p><script>alert(1)</script><br>x")).toBe("Tom & Co\n\nx");
  });
  it.each([
    ["amount", { Amount: "unavailable" }],
    ["amount", { Amount: null }],
    ["currency", { Amount: "USD 5,000.00" }],
    ["details", { Reference: null }],
    ["details", { Reference: "N/A" }],
    ["details", { "Transaction Date": "31-Feb-2026 10:00 WAT" }],
    ["details", { "Transaction Type": "REVIEW" }],
    ["details", { Account: "******" }],
    ["status", { Status: "PENDING" }],
    ["status", { Status: "REVERSED" }],
  ])("holds an email for a person: %s %j", (reason, over) =>
    expect(read(alertA(over))).toMatchObject({ result: "held", reason }),
  );
  it("holds an email whose subject and message disagree", () => {
    expect(read(alertA(), A, "Bank A Credit Alert - Acct *1234")).toMatchObject({ result: "held", reason: "details" });
    expect(read(alertA(), A, "Bank A Debit Alert - Acct *4321")).toMatchObject({ result: "held", reason: "details" });
  });
  it("holds a payment dated long after its own email, or years ahead", () => {
    const sent = new Date("2026-12-29T12:32:00+01:00"),
      on = (date: string, at: Date | null) =>
        read(alertA({ "Transaction Date": `${date} 12:30 WAT` }), A, "Bank A Alert", false, at);
    expect(on("29-Dec-2026", sent)).toMatchObject({ result: "alert" });
    expect(on("22-Dec-2026", sent)).toMatchObject({ result: "alert" });
    // Banks give value dates a few days ahead.
    expect(on("02-Jan-2027", sent)).toMatchObject({ result: "alert" });
    expect(on("29-Dec-2062", sent)).toMatchObject({ result: "held", reason: "details", parts: { occurredAt: null } });
    expect(on("30-Jan-2027", sent)).toMatchObject({
      why: "It is dated 30 Jan 2027, 12:30, long after the email was sent on 29 Dec 2026, 12:32.",
    });
    expect(on("29-Dec-2062", null)).toMatchObject({ result: "held", reason: "details" });
  });
  it("holds an email that gives two amounts", () =>
    expect(read(`${alertA()}\nAmount: NGN 9,000,000.00`)).toMatchObject({ result: "held", reason: "amount" }));
  it("holds an email that contradicts itself about which way the money went", () => {
    const amount = read(alertA({ Amount: "NGN 1,000.00 CR" })),
      opening = read(`A credit transaction has been processed on your account.\n${alertA()}`);
    expect(amount).toMatchObject({ result: "held", reason: "details", parts: { kind: null } });
    expect(opening).toMatchObject({ result: "held", why: expect.stringContaining("Its type says debit") });
    expect(read(`A debit transaction has been processed on your account.\n${alertA()}`).result).toBe("alert");
    expect(read(alertA({ Amount: "NGN 1,000.00 DR" })).result).toBe("alert");
  });
  it("holds an email whose total is not its amount, because charges moved as well", () => {
    const body = alertA({ Amount: "NGN 1,000.00" });
    expect(read(`${body}\nTotal: NGN 1,053.75`)).toMatchObject({
      result: "held",
      reason: "amount",
      why: expect.stringContaining("check how much moved"),
    });
    expect(read(`${body}\nTotal: NGN 1,000.00`)).toMatchObject({ result: "alert", parts: { amount: 100_000 } });
    // With no other amount there, the total is the amount.
    expect(read(alertA({ Amount: null, "Total Amount": "NGN 1,053.75" }))).toMatchObject({
      result: "alert",
      parts: { amount: 105_375 },
    });
  });
  it.each(["-NGN 5,000.00", "NGN 5,000.00 DR", "(NGN 5,000.00)", "NGN 5,000.00-", "₦-5,000.00"])(
    "reads an overdrawn balance written as %s",
    (balance) =>
      expect(read(alertA({ "Available Balance": balance }))).toMatchObject({
        result: "alert",
        parts: { balance: -500_000 },
      }),
  );
  it("passes over characters that cannot be seen", () =>
    expect(read(alertA({ Reference: "TXN\u200b900\ufeff", Amount: "NGN\u00a01,000.00" }))).toMatchObject({
      result: "alert",
      parts: { reference: "TXN900", amount: 100_000 },
    }));
  it("says what it read when a reference cannot be used", () =>
    expect(read(alertA({ Reference: "TXN900 (second attempt)" }))).toMatchObject({
      result: "held",
      why: expect.stringContaining("Its reference reads “TXN900 (second attempt)”"),
    }));
  it("does not trust a bank's name on another address", () =>
    expect(read(alertA(), "Bank A Alerts <alerts@bank-a.example.attacker.test>")).toMatchObject({
      result: "held",
      reason: "sender",
    }));
  it("keeps failed payments apart, with the bank's reason", () => {
    expect(read(alertA({ Status: "FAILED — insufficient funds. No funds were debited." }))).toMatchObject({
      result: "failed",
      why: "Insufficient funds",
    });
    expect(read(alertA({ Status: "SUCCESSFUL" }))).toMatchObject({ result: "alert" });
    expect(read(alertA({ Status: "UNSUCCESSFUL" }))).toMatchObject({ result: "failed" });
  });
  it("knows a notice when it sees one", () =>
    expect(read("Dear Customer,\nYour account has not been debited or credited.")).toMatchObject({ result: "notice" }));
  it("opens a forwarded email, even one forwarded twice", () => {
    const once = `FYI\n\n---------- Forwarded message ----------\nFrom: ${A}\nDate: Wed, 30 Dec 2026 11:02:00 +0100\nSubject: Bank A Debit Alert - Acct *1234\n\n${alertA()}`;
    expect(read(once, "Officer <officer@bas-finance.example>", "Fwd: Bank A Debit Alert")).toMatchObject({
      result: "alert",
      forwardedBy: "officer@bas-finance.example",
      parts: { bank: "Bank A", reference: "TXN900" },
    });
    const twice = `See below\n\n---------- Forwarded message ----------\nFrom: x@y.example\nSubject: Fwd: a\n\n${once}`;
    expect(insideForward(twice)?.from).toBe(A);
  });
  it("tells a name from a purpose", () => {
    expect(partyIn("Transfer to Northern Grain Merchants")).toBe("Northern Grain Merchants");
    expect(partyIn("Logistics Services Ltd")).toBe("Logistics Services Ltd");
    expect(partyIn("Transfer to Warehouse rent")).toBeNull();
    expect(partyIn("Depot services")).toBeNull();
    expect(turnOf({ reference: "TXN079" })).toBe(79);
    expect(turnOf({ reference: "TXNUNKNOWN" })).toBeNull();
  });
});

describe("opening files", () => {
  const bytes = (s: string) => new TextEncoder().encode(s);
  it("explains files it cannot use", async () => {
    await expect(openFile(bytes(""))).rejects.toThrow("empty");
    await expect(openFile(bytes("name,age\nAda,36"))).rejects.toThrow("not a file of transactions");
    await expect(openFile(bytes("%PDF-1.7 hello"))).rejects.toThrow("not a file of transactions");
    await expect(openFile(new Uint8Array([0x50, 0x4b, 3, 4, 0]))).rejects.toThrow("ZIP");
  });
  it("opens one .eml", async () => {
    const f = await openFile(
      bytes(`From: ${A}\r\nTo: x@y.example\r\nSubject: Hi\r\nDate: Tue, 29 Dec 2026 12:32:00 +0100\r\n\r\n${alertA()}`),
    );
    expect(f).toMatchObject({ format: "eml", broken: [] });
    expect(f.emails[0]).toMatchObject({ from: A, subject: "Hi" });
  });
  it("does not cut an email at a line that starts with From", async () => {
    const one = (body: string) => `From MAILER-DAEMON Tue Dec 29 12:32:00 2026\nFrom: ${A}\nSubject: x\n\n${body}\n\n`;
    const f = await openFile(bytes(one("From Monday 28 Dec 2026 we open late.\n>From here") + one("second")));
    expect(f.emails.map((e) => e.body.trim())).toEqual(["From Monday 28 Dec 2026 we open late.\nFrom here", "second"]);
  });
  it("counts rows it cannot open instead of dropping them", async () => {
    const f = await openFile(bytes(`From,Body\n${A},hello\n,no sender\n${A},\n`));
    expect([f.emails.length, f.broken.length]).toEqual([1, 2]);
  });
});

describe("who the other side is, in other banks’ words", () => {
  it.each([
    ["Wages for December", null],
    ["Salary Payment for December", null],
    ["Payment for Diesel", null],
    ["Rent Payment", null],
    ["Payment from Oak Stores", "Oak Stores"],
    ["Transfer to John Ade for rent", "John Ade"],
    ["NIP/GTB/MARY OKAFOR/INV 22", "MARY OKAFOR"],
    ["TRF/SALARY PAYMENT/DEC 2026", null],
    ["TRANSFER FROM CEDAR MILLS LTD", "CEDAR MILLS LTD"],
    ["Diesel for the mill", null],
  ])("%s", (about, name) => expect(partyIn(about)).toBe(name));
  it("gives a role when there is no name", () => {
    expect(roleIn("Refund from supplier")).toBe("Supplier");
    expect(roleIn("Transfer to Fuel supplier")).toBe("Fuel supplier");
    expect(roleIn("Warehouse rent")).toBeNull();
  });
  it("shortens a company’s name only by its legal form", () => {
    expect(["The Grain House Ltd", "Cedar Mills Nigeria Limited", "First Foods", "Plc"].map(shortName)).toEqual([
      "The Grain House",
      "Cedar Mills",
      "First Foods",
      "Plc",
    ]);
  });
});
