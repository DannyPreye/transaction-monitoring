import { describe, expect, it } from "vitest";
import { ANY_BANK, bankName, BANKS, banksWith } from "@/lib/banks";
import { linesOf, readAlert } from "@/lib/banks/read";
import { moment } from "@/lib/time";
import { traceOf } from "@/lib/trace";

const KNOWN = banksWith([
    { domain: "bank-c.example", bank: "Bank C" },
    { domain: "mail.bank-c.example", bank: "Bank C" },
    { domain: "bank-a-lagos.example", bank: "bank-a" },
  ]),
  C = "Bank C Alerts <alerts@bank-c.example>",
  read = (body: string, { subject = "Transaction alert", html = false, from = C } = {}) =>
    readAlert({ from, subject, html, body, sentAt: new Date("2027-01-05T10:00:00Z") }, KNOWN),
  /** What was read, in one line. */
  said = (...x: Parameters<typeof read>) => {
    const { result, parts: p, ...rest } = read(...x);
    return result === "alert"
      ? [
          p.bank,
          p.last4,
          p.kind,
          p.amount! / 100,
          moment(p.occurredAt!),
          p.reference,
          p.balance && p.balance / 100,
          p.about,
        ]
      : [result, "why" in rest && rest.why];
  };
const WANT = ["Bank C", "4821", "credit", 2_500_000, "5 Jan 2027, 10:15", "BC-00123", 12_500_000, "Invoice 77"];

describe("banks that a person added", () => {
  it("are known by their name, and may write from several addresses", () => {
    expect(KNOWN.map((b) => b.id)).toEqual(["bank-a", "bank-b", "Bank C"]);
    expect(KNOWN[2].domains).toEqual(["bank-c.example", "mail.bank-c.example"]);
    expect(bankName("Bank C")).toBe("Bank C");
    expect(bankName("bank-a")).toBe("Bank A");
    expect(bankName(null)).toBe("Unknown bank");
  });
  it("may be one of the two we know, writing from another address", () => {
    const body =
      "Account: ******1234\nTransaction Type: DEBIT\nAmount: NGN 500.00\nTransaction Date: 05-Jan-2027 10:15 WAT\nReference: TXN9";
    expect(said(body, { from: "alerts@bank-a-lagos.example" }).slice(0, 4)).toEqual(["bank-a", "1234", "debit", 500]);
    expect(
      readAlert({ from: "alerts@bank-a-lagos.example", subject: "", html: false, body, sentAt: null }),
    ).toMatchObject({
      result: "held",
      reason: "sender",
    });
  });

  it.each([
    [
      "labels on lines of their own, with other words for them",
      "Acct No: 00****4821\nTxn Type: Credit\nAmt: ₦2,500,000.00\nTxn Date: 05/01/2027 10:15 AM\nDesc: Invoice 77\nRef No: BC-00123\nAvail Bal: ₦12,500,000.00",
      {},
    ],
    [
      "one line, as in a text message",
      "Acct:****4821 Amt:NGN2,500,000.00 CR Desc:Invoice 77 Ref:BC-00123 Date:05-Jan-2027 10:15 Bal:NGN12,500,000.00",
      {},
    ],
    [
      "one line with bars",
      "Credit Alert | A/c: XX4821 | Amount: NGN 2,500,000.00 | Details: Invoice 77 | Txn Ref: BC-00123 | Time: 2027-01-05 10:15 | Balance: NGN 12,500,000.00",
      { subject: "Bank C Credit Alert" },
    ],
    [
      "the day and the clock on separate lines",
      "Account Number : ******4821\nDescription : Invoice 77\nAmount : NGN 2,500,000.00\nValue Date : 05-Jan-2027\nTime of Transaction : 10:15 AM\nReference Number : BC-00123\nAvailable Balance : NGN 12,500,000.00\nCurrent Balance : NGN 12,400,000.00",
      { subject: "Credit Alert" },
    ],
    [
      "money in and out in columns",
      "Account: 4821\nDebit:\nCredit: 2,500,000.00\nPosted On: 2027-01-05 10:15\nParticulars: Invoice 77\nTransaction ID: BC-00123\nClosing Balance: 12,500,000.00",
      {},
    ],
    [
      "sentences",
      "Dear Customer,\n\nYour account ****4821 has been credited with NGN 2,500,000.00 on 05-Jan-2027 at 10:15 AM. Description: Invoice 77\nRef: BC-00123. Your available balance is NGN 12,500,000.00.\n\nIf you did not expect this, call us.",
      {},
    ],
    [
      "a table in HTML",
      "<html><body><h2>Credit alert</h2><table><tr><td>Account</td><td>****4821</td><td>Amount</td><td>NGN 2,500,000.00</td></tr><tr><td>Date &amp; Time</td><td>5 January 2027 10:15</td></tr><tr><td>Narrative</td><td>Invoice 77</td></tr><tr><td>Reference</td><td>BC-00123</td></tr><tr><td>New Balance</td><td>NGN 12,500,000.00</td></tr></table></body></html>",
      { html: true },
    ],
  ])("reads %s", (_, body, options) => expect(said(body, options)).toEqual(WANT));

  it("holds what is missing or says two things, and never guesses", () => {
    const base = {
      Account: "****4821",
      Type: "Debit",
      Amount: "NGN 5,000.00",
      Date: "05-Jan-2027 10:15",
      Reference: "BC-9",
    };
    const without = (change: Record<string, string | null>) =>
      said(
        Object.entries({ ...base, ...change })
          .filter(([, v]) => v !== null)
          .map(([k, v]) => `${k}: ${v}`)
          .join("\n"),
      );
    expect(without({})).toEqual(["Bank C", "4821", "debit", 5000, "5 Jan 2027, 10:15", "BC-9", null, null]);
    expect(without({ Amount: null })).toEqual(["held", "It does not give an amount."]);
    expect(without({ Amount: "USD 5,000.00" })[1]).toMatch(/Only naira/);
    expect(without({ Date: "05-Jan-2027" })[1]).toMatch(/date and time read “05-Jan-2027”/);
    expect(without({ Reference: null })[1]).toMatch(/no reference/);
    expect(without({ Account: null })[1]).toMatch(/account number reads nothing/);
    expect(without({ Type: null })[1]).toMatch(/whether money came in or went out/);
    // Two amounts in sentences, and no label to say which is meant.
    expect(
      said(
        "Account: 4821\nRef: BC-9\nDate: 05-Jan-2027 10:15\nYou were debited with NGN 5,000.00 and debited with NGN 50.00.",
      ),
    ).toEqual(["held", expect.stringMatching(/^It does not give an amount\./)]);
  });
  it("does not take somebody else's account for ours", () => {
    const parts = (body: string) => read(body).parts.last4;
    expect(parts("Beneficiary Account: ****9999\nAccount: ****4821\nAmount: NGN 5.00")).toBe("4821");
    expect(parts("Beneficiary Account: ****9999\nAmount: NGN 5.00")).toBeNull();
    expect(parts("You sent NGN 5.00 to account 9999 on 05-Jan-2027 at 10:15.")).toBeNull();
  });
  it("shows where each value was read", () => {
    const body =
        "Your account ****4821 has been debited with NGN 5,000.00 on 05-Jan-2027 at 10:15 AM. Ref: BC-9 Desc: Diesel",
      { text, marks } = traceOf({ from: C, html: false, body }, KNOWN);
    expect(marks.map((m) => [m.field, text.slice(m.start, m.end)])).toEqual([
      ["account", "4821"],
      ["kind", "debited"],
      ["amount", "NGN 5,000.00"],
      ["time", "05-Jan-2027 at 10:15 AM"],
      ["reference", "BC-9"],
      ["about", "Diesel"],
    ]);
  });
  it("leaves the two banks it knows as strict as they were", () => {
    const line = "Acct:****1234 Amt:NGN5,000.00 DR Ref:X-1 Date:05-Jan-2027 10:15",
      a = BANKS[0];
    expect(linesOf(line, a)).toHaveLength(1);
    expect(linesOf(line, ANY_BANK).map((l) => l.value)).toEqual([
      "****1234",
      "NGN5,000.00 DR",
      "DR",
      "05-Jan-2027 10:15",
      "X-1",
    ]);
  });
  it("is not slowed down by a strange email", () => {
    for (const body of [
      "Amount: ".repeat(200_000),
      `Account${" ".repeat(9_000)}x`,
      "account 1111".repeat(800),
      `on ${"1".repeat(9_000)}`,
      " ; ".repeat(3_000),
    ]) {
      const from = performance.now();
      read(body);
      expect(performance.now() - from, body.slice(0, 20)).toBeLessThan(500);
    }
  });
});
