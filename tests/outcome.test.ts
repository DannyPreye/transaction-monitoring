import { describe, expect, it } from "vitest";
import { banksFrom } from "@/lib/banks";
import { readAlert } from "@/lib/banks/read";
import { openTable } from "@/lib/table";
import { traceOf } from "@/lib/trace";

/*
 * Whether the money moved. A payment that failed must never be counted, and a payment that went through must never be
 * left out because of a footer or a narration.
 */
const BANKS = banksFrom([{ domain: "meridian.example", bank: "Meridian Bank" }]),
  SENT = new Date("2027-01-06T09:17:00Z");
const read = (body: string, subject = "Debit Alert") =>
  readAlert({ from: "Meridian Bank <alerts@meridian.example>", subject, html: false, body, sentAt: SENT }, BANKS);
/** An alert with a label for everything, and one more line. */
const alert = (more = "", { type = "DEBIT", about = "Transfer to Supplier" } = {}) =>
  `Dear Customer,\n\nAccount: ******1234\nTransaction Type: ${type}\nAmount: NGN 1,000,000.00\nTransaction Date: 06-Jan-2027 10:15 WAT\nNarration: ${about}\nReference: TXN200\n${more}\nThank you for banking with us.\n`;
/** One where the label of the amount says which way the money went. */
const short = (first: string, more = "") =>
  `A/c No: XXXX1234\n${first}\nValue Date: 06/01/2027 10:15 AM WAT\nDescription: Vendor settlement\nTxn ID: HB200\n${more}\nPlease do not respond to this email.\n`;
const sentence = (text: string) => `Dear Customer,\n\n${text}\n\nThank you for banking with us.\n`;

describe("a payment that the bank says failed", () => {
  it.each([
    [
      "the label of the amount",
      short("Withdrawal declined: ₦1,000,000.00", "Reason: Insufficient funds"),
      "Insufficient funds",
    ],
    ["the label, the other way round", short("Failed withdrawal: ₦1,000,000.00"), null],
    [
      "a label that only says it was tried, and a status",
      short("Withdrawal attempted: ₦1,000,000.00", "Status: FAILED - insufficient funds"),
      "Insufficient funds",
    ],
    [
      "a line of its own",
      short("Withdrawal posted: ₦1,000,000.00", "Transaction declined: Daily limit reached"),
      "Daily limit reached",
    ],
    ["the status", alert("Status: UNSUCCESSFUL"), null],
    ["a status under another name", alert("Response: Insufficient funds"), "Insufficient funds"],
    ["the type", alert("", { type: "FAILED DEBIT" }), null],
    ["a type that says nothing else", alert("", { type: "DECLINED" }), null],
    ["a sentence", alert("This transaction could not be completed due to insufficient funds."), "Insufficient funds"],
    [
      "a sentence that breaks in the middle",
      alert("Please note that this transaction could\nnot be completed because the daily limit was reached."),
      "The daily limit was reached",
    ],
    ["a sentence about the account", alert("Your account was not debited."), null],
    [
      "a sentence with a comma and a question to call",
      alert("This transaction was declined, for any enquiries call 0700 000 000."),
      null,
    ],
    ["a heading", `Transaction declined\n\n${alert()}`, null],
    [
      "nothing but a sentence",
      sentence("A debit of NGN 1,000,000.00 on your account ******1234 on 06-Jan-2027 10:15 failed. Ref: TXN200"),
      null,
    ],
    [
      "what the bank could not do",
      sentence(
        "We could not process a debit of NGN 1,000,000.00 on your account ******1234 on 06-Jan-2027 10:15. Ref: TXN200",
      ),
      null,
    ],
  ] as const)("said in %s", (_, body, why) => {
    const r = read(body);
    expect(r).toMatchObject({
      result: "failed",
      failed: why ?? "The bank gave no reason",
      why: why ?? "The bank gave no reason",
      parts: { kind: "debit", amount: 100_000_000, last4: "1234" },
    });
  });
  it("said in the subject", () =>
    expect(read(short("Withdrawal posted: ₦1,000,000.00"), "Transaction Alert | DR | **1234 | DECLINED").result).toBe(
      "failed",
    ));
  it("shows where that was read", () => {
    const { text, marks } = traceOf({ html: false, body: short("Withdrawal declined: ₦1,000,000.00") }),
      at = (field: string) => marks.filter((m) => m.field === field).map((m) => text.slice(m.start, m.end));
    expect([at("kind"), at("status"), at("amount")]).toEqual([["Withdrawal"], ["declined"], ["₦1,000,000.00"]]);
  });
});

describe("a payment that a person has to look at", () => {
  it.each([
    ["is waiting", short("Withdrawal pending: ₦1,000,000.00")],
    ["was tried, and no more is said", short("Withdrawal attempted: ₦1,000,000.00")],
    ["was reversed, by its label", short("Withdrawal reversed: ₦1,000,000.00")],
    ["was reversed, by a sentence", alert("This transaction has been reversed.")],
    ["was reversed, by its type", alert("", { type: "DEBIT REVERSAL" })],
    ["waits for approval", alert("This transaction is pending approval.")],
    ["has yet to happen", alert("Your account will be debited with NGN 1,000,000.00 on the next working day.")],
    ["went through and failed", alert("Status: SUCCESSFUL\nPayment Status: FAILED")],
    ["went through and failed, in words", alert("Status: SUCCESSFUL\nThis transaction was declined.")],
    ["has a status nobody knows", alert("Status: CODE 91")],
  ])("%s", (_, body) =>
    expect(read(body)).toMatchObject({
      result: "held",
      reason: "status",
      failed: null,
      why: expect.stringContaining("so we cannot tell whether the money moved"),
    }),
  );
});

describe("a payment that went through", () => {
  it.each([
    "If your account was not debited, please ignore this message.",
    "If this transaction was declined at the counter or you did not make it, call us.",
    "Should this transaction be declined, you will get another message.",
    "When a payment is declined, we send you a message.",
    "A payment is declined if there is not enough money in the account.",
    "For failed transactions, please call 0700 000 000.",
    "Transactions that were declined are not shown here.",
    "Was this transaction declined at the till? Tell us.",
    "Reversals of failed payments take up to 48 hours.",
    "If you would prefer that we do not display your balance in every alert, please dial *000#.",
    "E-mail transmission cannot be guaranteed to be secure or error-free, as information could be lost.",
    "We are unable to respond to messages sent to this address.",
    "You will be charged NGN 4.00 for this message.",
    "VAT will be debited separately.",
    "This is an automated message. Please do not reply. Your card details are never asked for.",
    "Status: SUCCESSFUL",
    "Status: Approved or completed successfully",
    "Response: 00\nResult: Thank you",
  ])("with this under it: %s", (footer) =>
    expect(read(alert(footer))).toMatchObject({ result: "alert", failed: null, parts: { amount: 100_000_000 } }),
  );
  it.each(["Refund of failed transfer TXN071", "Reversal: transfer was declined", "Payment for cancelled order"])(
    "whose narration is “%s”",
    (about) => {
      const body = alert("", { type: "CREDIT", about });
      expect(read(body, "Credit Alert")).toMatchObject({ result: "alert", parts: { kind: "credit", about } });
      // Some banks put the narration in the subject.
      expect(read(body, `Credit Alert: ${about}`).result).toBe("alert");
    },
  );
  it("whose label says that it did", () => {
    expect(read(short("Withdrawal successful: ₦1,000,000.00"))).toMatchObject({ result: "alert" });
    expect(read(short("Payment received: ₦1,000,000.00"), "Credit Alert")).toMatchObject({
      result: "alert",
      parts: { kind: "credit" },
    });
  });
  it("whose type and amount are under labels that say the same thing", () => {
    const body = alert().replace("Amount:", "Amount Debited:");
    expect(read(body)).toMatchObject({ result: "alert", parts: { kind: "debit", amount: 100_000_000 } });
    // One that says the opposite is not taken for the amount.
    expect(read(alert().replace("Amount:", "Amount Credited:"))).toMatchObject({ result: "held", reason: "amount" });
  });
});

describe("a row from a bank statement", () => {
  const rows = (table: string) => openTable(table).emails.map((e) => readAlert(e, BANKS));
  it("moved the money, whatever its narration says", () => {
    const read = rows(`Date,Bank,Account,Description,Debit,Credit,Balance,Reference
05/01/2027 10:00,Meridian Bank,******1234,Refund of failed transfer,,"50,000.00","1,050,000.00",S1
05/01/2027 11:00,Meridian Bank,******1234,NIP REVERSAL: transaction was declined,,"70,000.00","1,120,000.00",S2
05/01/2027 12:00,Meridian Bank,******1234,Cancelled order,"20,000.00",,"1,100,000.00",S3`);
    expect(read.map((r) => [r.result, r.parts.kind, r.parts.amount])).toEqual([
      ["alert", "credit", 5_000_000],
      ["alert", "credit", 7_000_000],
      ["alert", "debit", 2_000_000],
    ]);
  });
  it("did not, when the table has a column that says so", () => {
    const read = rows(`Date,Bank,Account,Type,Amount,Reference,Status
05/01/2027 10:00,Meridian Bank,******1234,Debit,"50,000.00",S1,Declined
05/01/2027 11:00,Meridian Bank,******1234,Debit,"70,000.00",S2,Reversed
05/01/2027 12:00,Meridian Bank,******1234,Debit,"20,000.00",S3,Successful`);
    expect(read.map((r) => r.result)).toEqual(["failed", "held", "alert"]);
  });
});
