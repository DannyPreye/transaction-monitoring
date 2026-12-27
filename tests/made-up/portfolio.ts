import { strToU8, zipSync } from "fflate";

/**
 * A second set of made-up companies, at banks whose emails look nothing like the supplied ones. It shows that the app
 * is not built around one file: the ZIP is loaded into a portfolio of its own, and nothing about it is known here.
 */
type Way = "credit" | "debit";
type House = {
  company: string;
  bank: string;
  from: string;
  last4: string;
  /** What this bank's references start with. */ code: string;
  /** In naira, like every amount in this file. */ opening: number;
  floor: number;
  large: number;
  /** What it is paid for and pays for, in turn, with the usual amount. */ plan: [Way, string, number][];
  /** How much of the usual came in on each day. */ credits: number[];
  body: (t: Moved, printed: string | null) => string;
  html?: boolean;
  subject: (t: Moved) => string;
};
type Moved = {
  house: House;
  reference: string;
  way: Way;
  amount: number;
  about: string;
  day: number;
  at: number;
  balance: number;
};

const OPENED = "2 November 2026",
  DAYS = 10,
  /** Minutes after midnight. */ TIMES = [9 * 60 + 10, 11 * 60 + 35, 14 * 60 + 20, 16 * 60 + 45],
  SWING = [1, 0.9, 1.15, 0.8, 1.05, 1.25, 0.95];
const two = (n: number) => String(n).padStart(2, "0"),
  money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  clock = (at: number) => `${two(Math.floor(at / 60))}:${two(at % 60)}`,
  /** 2:20 PM, as some banks write it. */
  half = (at: number) => `${two(Math.floor(at / 60) % 12 || 12)}:${two(at % 60)} ${at < 720 ? "AM" : "PM"}`;

const HOUSES: House[] = [
  {
    company: "Delta Foods",
    bank: "Bank C",
    from: "Bank C Alerts <alerts@bank-c.example>",
    last4: "2468",
    code: "BC-",
    opening: 12_000_000,
    floor: 3_000_000,
    large: 3_000_000,
    plan: [
      ["credit", "Transfer from Sunrise Supermarkets", 2_400_000],
      ["debit", "Transfer to Golden Harvest Mills", 2_600_000],
      ["credit", "POS settlement", 1_350_000],
      ["debit", "Cold store rent", 700_000],
      ["debit", "Transfer to Prime Packaging Ltd", 1_150_000],
    ],
    credits: [1, 1, 0.9, 0.8, 0.9, 0.7, 0.6, 0.6, 1, 1.4],
    subject: (t) => `Bank C ${t.way === "credit" ? "Credit" : "Debit"} Alert`,
    body: (t, printed) =>
      [
        "Dear Valued Customer,",
        "",
        `Acct No: 00****${t.house.last4}`,
        `Txn Type: ${t.way === "credit" ? "Credit" : "Debit"}`,
        `Amt: ₦${money(t.amount)}`,
        `Txn Date: ${two(t.day)}/11/2026 ${half(t.at)}`,
        `Desc: ${t.about}`,
        `Ref No: ${t.reference}`,
        ...(printed ? [`Avail Bal: ₦${printed}`] : []),
        "",
        "Bank C will never ask for your PIN.",
      ].join("\n"),
  },
  {
    company: "Orion Textiles",
    bank: "Bank D",
    from: "Bank D <notify@bank-d.example>",
    last4: "3579",
    code: "D",
    opening: 6_500_000,
    floor: 2_500_000,
    large: 3_000_000,
    plan: [
      ["debit", "Transfer to Kano Cotton Merchants", 1_900_000],
      ["credit", "Transfer from Lagoon Fashion House", 1_600_000],
      ["credit", "Shop sales", 840_000],
      ["debit", "Diesel purchase", 310_000],
      ["credit", "Export proceeds", 1_150_000],
      ["debit", "Staff salaries", 1_050_000],
    ],
    credits: [1, 1.1, 1, 1.2, 1, 1.1, 1, 0.9, 1.1, 1],
    subject: (t) => `Your account was ${t.way}ed`,
    body: (t, printed) =>
      [
        "Hello,",
        "",
        `Your account ****${t.house.last4} has been ${t.way}ed with NGN ${money(t.amount)} on ${two(t.day)}-Nov-2026 at ${half(t.at)}. Description: ${t.about}`,
        `Ref: ${t.reference}.${printed ? ` Your available balance is NGN ${printed}.` : ""}`,
        "",
        "If you did not expect this, call us.",
      ].join("\n"),
  },
  {
    company: "Vega Logistics",
    bank: "Bank E",
    from: "Bank E e-Alert <e-alert@bank-e.example>",
    last4: "8642",
    code: "EB",
    opening: 20_000_000,
    floor: 6_000_000,
    large: 4_000_000,
    plan: [
      ["credit", "Transfer from Coastal Cement Depot", 3_900_000],
      ["debit", "Transfer to Swift Tyres Ltd", 2_700_000],
      ["debit", "Fuel supplier", 3_300_000],
      ["credit", "Haulage income", 2_600_000],
      ["debit", "Vehicle maintenance", 1_400_000],
    ],
    credits: [1.1, 1, 1, 0.8, 0.6, 0.5, 0.6, 0.9, 1.1, 1.2],
    html: true,
    subject: (t) => `${t.way === "credit" ? "CR" : "DR"} notification on your account`,
    body: (t, printed) =>
      `<html><body><h3>Transaction notification</h3><table>${[
        ["Account Number", `XXXXXX${t.house.last4}`],
        ["Transaction Type", t.way === "credit" ? "CR" : "DR"],
        ["Transaction Amount", `NGN ${money(t.amount)}`],
        ["Date &amp; Time", `${t.day} November 2026 ${clock(t.at)}`],
        ["Narrative", t.about],
        ["Reference", t.reference],
        ...(printed ? [["New Balance", `NGN ${printed}`]] : []),
      ]
        .map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`)
        .join("")}</table></body></html>`,
  },
];

/** What one company was paid and paid, in order, with the balance its bank would have shown. */
function movesOf(house: House): Moved[] {
  const out: Moved[] = [];
  let balance = house.opening;
  for (let i = 0; i < DAYS * TIMES.length; i++) {
    const d = Math.floor(i / TIMES.length),
      [way, about, usual] = house.plan[i % house.plan.length],
      // Whole thousands, and now and then some kobo.
      amount =
        Math.round((usual * SWING[i % 7] * (way === "credit" ? house.credits[d] : 1)) / 1000) * 1000 +
        (i % 9 === 4 ? 350.5 : 0);
    balance += way === "credit" ? amount : -amount;
    out.push({
      house,
      reference: `${house.code}${String(1001 + i)}`,
      way,
      amount,
      about,
      day: 2 + d,
      at: TIMES[i % TIMES.length] + (i % 7),
      balance,
    });
  }
  return out;
}

type Mail = { id: string; from: string; subject: string; day: number; at: number; html?: boolean; body: string };
const mailOf = (t: Moved, i: number): Mail => ({
  id: t.reference.toLowerCase(),
  from: t.house.from,
  subject: t.house.subject(t),
  day: t.day,
  at: t.at + 2,
  html: t.house.html,
  // Not every email gives a balance.
  body: t.house.body(t, i % 3 === 1 ? null : money(t.balance)),
});

function mailbox(all: Moved[][]) {
  const [delta, orion, vega] = all.map((moves) => moves.map(mailOf)),
    [c, d] = HOUSES,
    odd: Mail[] = [
      // The same emails again, and one that was sent a second time.
      delta[3],
      orion[17],
      vega[8],
      { ...delta[20], id: `${delta[20].id}-again`, at: delta[20].at + 14 },
      // The payment did not go through, so no money moved.
      {
        id: "bc-failed",
        from: c.from,
        subject: "Bank C Debit Alert - unsuccessful",
        day: 9,
        at: 12 * 60 + 2,
        body: [
          `Acct No: 00****${c.last4}`,
          "Txn Type: Debit",
          "Amt: ₦2,900,000.00",
          "Txn Date: 09/11/2026 12:00 PM",
          "Desc: Transfer to Golden Harvest Mills",
          "Ref No: BC-7001",
          "Status: FAILED - insufficient funds. No funds were debited.",
        ].join("\n"),
      },
      // An account that is not in the list.
      {
        id: "bc-unknown",
        from: c.from,
        subject: "Bank C Credit Alert",
        day: 6,
        at: 10 * 60 + 31,
        body: [
          "Acct No: 00****9090",
          "Txn Type: Credit",
          "Amt: ₦640,000.00",
          "Txn Date: 06/11/2026 10:30 AM",
          "Desc: Transfer from Unity Stores",
          "Ref No: BC-9001",
        ].join("\n"),
      },
      // The amount is missing.
      {
        id: "d-no-amount",
        from: d.from,
        subject: "Your account was debited",
        day: 8,
        at: 13 * 60 + 5,
        body: `Hello,\n\nYour account ****${d.last4} has been debited on 08-Nov-2026 at 01:00 PM. Description: Bank charges\nRef: D7002.\n`,
      },
      // Not about a payment.
      {
        id: "d-notice",
        from: d.from,
        subject: "Our branches close early on Friday",
        day: 5,
        at: 8 * 60,
        body: "Dear customer,\n\nOur branches close at 2 PM this Friday. No transaction is associated with this notice.\n",
      },
    ],
    list = [...delta, ...orion, ...vega, ...odd],
    // An export has no order one can rely on. 53 has no factor in common with the number of emails.
    mixed = list.map((_, i) => list[(i * 53) % list.length]);
  return mixed
    .map((m) =>
      [
        "From made-up@waterline.example Thu Nov 12 08:00:00 2026",
        `From: ${m.from}`,
        "To: portfolio-alerts@bas-finance.example",
        `Date: ${two(m.day)} Nov 2026 ${clock(m.at)}:00 +0100`,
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
    )
    .join("\n");
}

function readme(all: Moved[][]) {
  const whole = (n: number) => n.toLocaleString("en-US"),
    row = (cells: string[]) =>
      cells
        .map((c, i) => c.padEnd([18, 8, 16, 15, 18, 0][i]))
        .join("  ")
        .trimEnd(),
    sum = (moves: Moved[], way: Way) => moves.filter((t) => t.way === way).reduce((a, t) => a + t.amount, 0);
  return [
    "A SECOND SET OF MADE-UP COMPANIES",
    "",
    "For testing Waterline with data it was not built around. Every company, bank, account and payment is made up.",
    "",
    `COMPANY / ACCOUNT REGISTRY (opening of ${OPENED})`,
    row(["Company", "Bank", "Account suffix", "Opening NGN", "Liquidity floor", "Large outgoing transfer"]),
    ...HOUSES.map((h) => row([h.company, h.bank, h.last4, whole(h.opening), whole(h.floor), whole(h.large)])),
    "",
    "WHAT YOU SHOULD SEE",
    ...all.map(
      (moves) =>
        `${moves[0].house.company}: ${moves.length} transactions, total inflows NGN ${money(sum(moves, "credit"))}, total outflows NGN ${money(sum(moves, "debit"))}, estimated balance NGN ${money(moves.at(-1)!.balance)}`,
    ),
    `The mailbox has ${all.flat().length + 8} emails: ${all.flat().length} transactions, 4 repeats, 1 failed payment, 1 from an account that is`,
    "not in the list, 1 without an amount and 1 that is not about a payment.",
    "",
  ].join("\n");
}

/** The ZIP: a mailbox and a list of accounts, like the supplied one. */
export function otherPortfolio() {
  const all = HOUSES.map(movesOf);
  return zipSync({
    "README.txt": strToU8(readme(all)),
    "bank_notifications.mbox": strToU8(mailbox(all)),
  });
}
