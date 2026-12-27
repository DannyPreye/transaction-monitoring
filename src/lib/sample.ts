/**
 * Made-up emails for testing an import. They carry on from where the 200 emails end, and each one tests something:
 * new payments out of order, an exact copy, a second copy, a contradiction, an unknown account, a refused payment,
 * dollars, an impostor, and a message about no payment at all.
 */
type Made = { id: string; from: "a" | "b" | "fake"; subject: string; sent: string; body: string; html?: boolean };
const FROM = {
  a: "Bank A Alerts <alerts@bank-a.example>",
  b: "Bank B Alerts <notifications@bank-b.example>",
  fake: "Bank A Alerts <alerts@bank-a-security.example>",
};
const bankA = (
  kind: "CREDIT" | "DEBIT",
  amount: string,
  time: string,
  about: string,
  reference: string,
  more: { balance?: string; status?: string; account?: string } = {},
) =>
  [
    "Dear Customer,",
    "",
    `A ${kind.toLowerCase()} transaction has been processed on your account.`,
    `Account: ******${more.account ?? "1234"}`,
    `Transaction Type: ${kind}`,
    `Amount: NGN ${amount}`,
    `Transaction Date: 01-Jan-2027 ${time} WAT`,
    `Narration: ${about}`,
    `Reference: ${reference}`,
    ...(more.balance ? [`Available Balance: NGN ${more.balance}`] : []),
    ...(more.status ? [`Status: ${more.status}`] : []),
    "",
    "Thank you for banking with Bank A.",
    "This is an automated message; do not reply.",
  ].join("\n");
const bankB = (line: string, time: string, about: string, reference: string, balance?: string) =>
  [
    "Transaction notification",
    "",
    "A/c No: XXXX5678",
    line,
    `Value Date: 01/01/2027 ${time} WAT`,
    `Description: ${about}`,
    `Txn ID: ${reference}`,
    ...(balance ? [`Bal: ₦${balance}`] : []),
    "",
    "Bank B electronic banking service.",
    "Please do not respond to this email.",
  ].join("\n");

const first: Made = {
  id: "made-up-txn092",
  from: "a",
  subject: "Bank A Credit Alert - Acct *1234",
  sent: "Fri, 01 Jan 2027 09:02:00 +0100",
  body: bankA("CREDIT", "3,200,000.00", "09:00", "Transfer from Northern Grain Merchants", "TXN092", {
    balance: "5,855,000.00",
  }),
};
export const SAMPLE: Made[] = [
  // Newer than the next one, although it comes first in the file.
  {
    id: "made-up-hb093",
    from: "b",
    subject: "Transaction Alert | DR | **5678",
    sent: "Fri, 01 Jan 2027 10:37:00 +0100",
    body: bankB("Withdrawal posted: ₦11,200,000.00", "10:35 AM", "Vendor settlement", "HB093", "10,080,000.00"),
  },
  {
    id: "made-up-hb092",
    from: "b",
    subject: "Transaction Alert | CR | **5678",
    sent: "Fri, 01 Jan 2027 10:07:00 +0100",
    body: bankB("Deposit received: ₦6,400,000.00", "10:05 AM", "Wholesale buyer", "HB092", "21,280,000.00"),
  },
  first,
  first,
  {
    ...first,
    id: "made-up-txn092-again",
    sent: "Fri, 01 Jan 2027 09:20:00 +0100",
    html: true,
    body: `<html><body><div>${first.body.replaceAll("\n", "<br>\n")}</div></body></html>`,
  },
  {
    id: "made-up-txn092-other",
    from: "a",
    subject: "Bank A Credit Alert - Acct *1234",
    sent: "Fri, 01 Jan 2027 09:41:00 +0100",
    body: bankA("CREDIT", "2,300,000.00", "09:00", "Transfer from Northern Grain Merchants", "TXN092"),
  },
  {
    id: "made-up-txn093",
    from: "a",
    subject: "Bank A Debit Alert - Acct *1234",
    sent: "Fri, 01 Jan 2027 12:32:00 +0100",
    body: bankA("DEBIT", "4,900,000.00", "12:30", "Transfer to XYZ Suppliers", "TXN093", { balance: "955,000.00" }),
  },
  {
    id: "made-up-txn094",
    from: "a",
    subject: "Bank A Debit Attempt - unsuccessful - Acct *1234",
    sent: "Fri, 01 Jan 2027 13:01:00 +0100",
    body: bankA("DEBIT", "3,000,000.00", "13:00", "Transfer to Haulage Partners", "TXN094", {
      status: "FAILED — insufficient funds. No funds were debited.",
    }).replace("A debit transaction has been processed on your account.\n", ""),
  },
  {
    id: "made-up-unknown",
    from: "a",
    subject: "Bank A Credit Alert - Acct *4321",
    sent: "Fri, 01 Jan 2027 11:02:00 +0100",
    body: bankA("CREDIT", "1,500,000.00", "11:00", "Transfer from Riverside Cold Stores", "TXN701", {
      account: "4321",
      balance: "4,500,000.00",
    }),
  },
  {
    id: "made-up-dollars",
    from: "b",
    subject: "Transaction Alert | CR | **5678",
    sent: "Fri, 01 Jan 2027 14:07:00 +0100",
    body: bankB("Deposit received: USD 12,500.00", "02:05 PM", "Export settlement", "HB094"),
  },
  {
    id: "made-up-impostor",
    from: "fake",
    subject: "Bank A Debit Alert - Acct *1234",
    sent: "Fri, 01 Jan 2027 15:02:00 +0100",
    body: bankA("DEBIT", "9,000,000.00", "15:00", "Transfer to Premium Holdings", "TXN095", { balance: "0.00" }),
  },
  {
    id: "made-up-statement",
    from: "a",
    subject: "Your December statement is ready",
    sent: "Fri, 01 Jan 2027 08:00:00 +0100",
    body: "Dear Customer,\n\nYour statement for December 2026 is ready in online banking.\nNo transaction is associated with this notice.\n\nThank you.",
  },
];

/** The same emails as a mailbox file. */
export const sampleMailbox = () =>
  SAMPLE.map((m) =>
    [
      "From made-up@waterline.example Fri Jan  1 16:00:00 2027",
      `From: ${FROM[m.from]}`,
      "To: portfolio-alerts@bas-finance.example",
      `Date: ${m.sent}`,
      `Subject: ${m.subject}`,
      `Message-ID: <${m.id}@waterline.example>`,
      `Content-Type: text/${m.html ? "html" : "plain"}; charset="utf-8"`,
      "Content-Transfer-Encoding: 8bit",
      "MIME-Version: 1.0",
      "X-Note: Made up for testing Waterline",
      "",
      m.body,
      "",
    ].join("\n"),
  ).join("\n");
