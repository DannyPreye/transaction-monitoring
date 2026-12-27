import { describe, expect, it } from "vitest";
import { banksFrom } from "@/lib/banks";
import { readAlert } from "@/lib/banks/read";
import { moment } from "@/lib/time";

/*
 * Layouts the app was not written for. Each one is the same payment, so there is one right answer. An email may be
 * held when it is unclear, but it must never be read wrongly.
 */
const BANKS = banksFrom([{ domain: "meridian.example", bank: "Meridian Bank" }]),
  FROM = "Meridian Bank <alerts@meridian.example>",
  SENT = new Date("2027-01-05T09:16:00Z");
type Options = { subject?: string; html?: boolean; sentAt?: Date | null; banks?: typeof BANKS };
const read = (
  body: string,
  { subject = "Transaction alert", html = false, sentAt = SENT, banks = BANKS }: Options = {},
) => readAlert({ from: FROM, subject, html, body, sentAt }, banks);
const said = (body: string, options?: Options) => {
  const r = read(body, options),
    p = r.parts;
  return r.result === "alert"
    ? [
        p.last4,
        p.kind,
        p.amount! / 100,
        moment(p.occurredAt!),
        p.reference,
        p.balance === null ? null : p.balance / 100,
      ]
    : [r.result, "why" in r ? r.why : ""];
};
const RIGHT = ["4821", "credit", 2_500_000, "5 Jan 2027, 10:15", "MB-00123", 12_500_000];

const STYLES: [string, string, Options?][] = [
  [
    "a notice with one label on each line, and the type only in a sentence",
    `Electronic Notification Service

We wish to inform you that a Credit transaction occurred on your account with us.

The details of this transaction are shown below:

Account Number : ******4821
Transaction Location : 205
Description : INVOICE 77
Amount : NGN 2,500,000.00
Value Date : 05-Jan-2027
Remarks : INVOICE 77 FEB
Time of Transaction : 10:15 AM
Document Number : MB-00123

The balances on this account as at 10:15 AM are as follows;
Current Balance : NGN 12,500,000.00
Available Balance : NGN 12,500,000.00`,
  ],
  [
    "a text message with semicolons",
    "Txn: Credit; Ac: 20XXXX4821; Amt: NGN 2,500,000.00; Des: INVOICE 77; Date: 05-Jan-2027 10:15; Ref: MB-00123; Bal: NGN 12,500,000.00",
  ],
  [
    "one sentence, all capitals",
    "YOUR ACCT 304XXX4821 HAS BEEN CREDITED WITH NGN2,500,000.00 ON 05-JAN-2027 10:15:00 BY INVOICE 77. REF: MB-00123. BAL: NGN12,500,000.00CR",
  ],
  [
    "month names first, with the weekday",
    "Account: ****4821\nTransaction Type: Credit\nAmount: ₦2,500,000.00\nTransaction Date: Tuesday, January 5th, 2027 10:15 AM\nTransaction Reference: MB-00123\nBalance: ₦12,500,000.00",
  ],
  ["a short year", "A/C: ****4821\nCR: 2,500,000.00\nDate: 05-JAN-27 10:15\nRef No: MB-00123\nBal: 12,500,000.00"],
  [
    "the month before the day, which only the sending date can tell",
    "Account Number: 100****4821\nTransaction Type: CREDIT\nAmount: 2,500,000.00\nCurrency: NGN\nTransaction Date: 01/05/2027 10:15:00 AM\nReference: MB-00123\nAvailable Balance: 12,500,000.00",
  ],
  [
    "the clock before the day",
    "Account: *4821\nType: CR\nAmount: NGN2,500,000.00\nTime: 10:15 05/01/2027\nReference: MB-00123\nBalance: NGN12,500,000.00",
  ],
  [
    "cards in HTML, the label above its value and no colon",
    `<html><head><style>p{color:red}</style></head><body><h1>Money in</h1><div><p>Amount</p><p>₦2,500,000.00</p></div>
<div><p>Account Number</p><p>******4821</p></div><div><p>Transaction Type</p><p>Credit</p></div><div><p>Date &amp; Time</p><p>5 Jan 2027, 10:15 AM</p></div>
<div><p>Transaction Reference</p><p>MB-00123</p></div><div><p>Available Balance</p><p>₦12,500,000.00</p></div></body></html>`,
    { html: true },
  ],
  [
    "a table in HTML with the labels across the top",
    `<table><tr><th>Date</th><th>Account</th><th>Description</th><th>Reference</th><th>Type</th><th>Amount (NGN)</th><th>Balance (NGN)</th></tr>
<tr><td>05/01/2027 10:15</td><td>****4821</td><td>Invoice 77</td><td>MB-00123</td><td>CR</td><td>2,500,000.00</td><td>12,500,000.00</td></tr></table>`,
    { html: true },
  ],
  [
    "a table in HTML, two columns, with rows that do not matter",
    `<table><tr><td colspan="2">Credit Transaction Notification</td></tr><tr><td>Account Name</td><td>CEDAR MILLS LTD</td></tr><tr><td>Account Number</td><td>30****4821</td></tr>
<tr><td>Transaction Amount</td><td>NGN2,500,000.00</td></tr><tr><td>Transaction Branch</td><td>HEAD OFFICE</td></tr><tr><td>Transaction Date</td><td>2027-01-05 10:15:33</td></tr>
<tr><td>Beneficiary Account</td><td>****1111</td></tr><tr><td>Reference Number</td><td>MB-00123</td></tr><tr><td>Cleared Balance</td><td>NGN12,500,000.00</td></tr></table>`,
    { html: true, subject: "Credit Transaction Notification" },
  ],
  [
    "ISO dates and full account numbers",
    "Account number: 0123454821\nDirection: Credit\nAmount: 2500000.00 NGN\nTimestamp: 2027-01-05T10:15:00+01:00\nTransaction ID: MB-00123\nBalance after transaction: 12500000.00 NGN",
  ],
  [
    "a colleague's forward",
    `See below.

---------- Forwarded message ---------
From: Meridian Bank <alerts@meridian.example>
Date: Tue, 5 Jan 2027 at 10:16
Subject: Credit Alert
To: <accounts@cedar.example>

Acct No: ****4821
Amt: NGN2,500,000.00
Txn Type: CR
Txn Date: 05/01/2027 10:15
Txn Ref: MB-00123
Avail Bal: NGN12,500,000.00`,
    { subject: "Fwd: Credit Alert" },
  ],
];

describe("alert layouts the app has never seen", () => {
  it.each(STYLES)("%s", (_, body, options) => expect(said(body, options)).toEqual(RIGHT));

  it("takes the other party from its own label", () => {
    const party = (line: string) =>
      read(`Account: ****4821\nType: Debit\nAmount: NGN 5.00\nDate: 05-Jan-2027 10:15\nRef: MB-1\n${line}`).parts.party;
    expect(party("Beneficiary: Cedar Mills Ltd")).toBe("Cedar Mills Ltd");
    expect(party("Beneficiary Name: ADA OBI")).toBe("ADA OBI");
    expect(party("Narration: Transfer to Cedar Mills Ltd")).toBe("Cedar Mills Ltd");
    expect(party("Narration: Diesel")).toBeNull();
  });

  it("holds what it cannot be sure of", () => {
    // Only three digits: the account cannot be told.
    expect(said("Account: 0******821\nCredit: NGN 5.00\nDate: 05-Jan-2027 10:15\nRef: MB-1")[0]).toBe("held");
    // Another currency, in a line of its own.
    expect(
      said("Account: ****4821\nType: Credit\nCurrency: USD\nAmount: 5,000.00\nDate: 05-Jan-2027 10:15\nRef: MB-1")[1],
    ).toMatch(/Only naira/);
    // An email about nothing at all.
    expect(said("Dear customer,\nOur branches are closed on 1 January.")[0]).toBe("notice");
  });

  it("uses the time it was sent when only the day is given, and the day alone when that does not help", () => {
    const body = "Account: ****4821\nType: Credit\nAmount: NGN 5.00\nDate: 05-Jan-2027\nRef: MB-1";
    expect(said(body)[3]).toBe("5 Jan 2027, 10:16");
    expect(said(body, { sentAt: new Date("2027-01-08T09:00:00Z") })[3]).toBe("5 Jan 2027");
    expect(said(body, { sentAt: null })[3]).toBe("5 Jan 2027");
  });

  it("reads numbers alone as day first, unless only the other way fits", () => {
    const on = (date: string, sentAt: Date | null) =>
      said(`Account: ****4821\nType: Credit\nAmount: NGN 5.00\nDate: ${date} 10:15\nRef: MB-1`, { sentAt })[3];
    expect(on("05/01/2027", SENT)).toBe("5 Jan 2027, 10:15");
    expect(on("01/05/2027", SENT)).toBe("5 Jan 2027, 10:15");
    // Nothing to go by: day first, as banks here write it.
    expect(on("01/02/2027", null)).toBe("1 Feb 2027, 10:15");
    expect(on("01/25/2027", null)).toBe("25 Jan 2027, 10:15");
  });
});

describe("a bank whose emails have no reference", () => {
  const plain = banksFrom([{ domain: "meridian.example", bank: "Meridian Bank", noRefs: true }]),
    body = (more = "Balance: NGN 90.00") =>
      `Account: ****4821\nType: Credit\nAmount: NGN 5.00\nDate: 05-Jan-2027 10:15\n${more}`,
    ref = (text: string) => read(text, { banks: plain }).parts.reference;
  it("gets one made from what the email does say, the same one every time", () => {
    expect(ref(body())).toMatch(/^NR-[0-9A-Z]{8}$/);
    expect(ref(body())).toBe(ref(body("Balance: NGN 90.00\nThank you.")));
    expect(ref(body("Balance: NGN 95.00"))).not.toBe(ref(body()));
    expect(ref(body().replace("5.00", "6.00"))).not.toBe(ref(body()));
  });
  it("still uses a reference when there is one", () => expect(ref(body("Ref: MB-7"))).toBe("MB-7"));
  it("is only for banks known to work that way", () => {
    expect(read(body()).result).toBe("held");
  });
});
