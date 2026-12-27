import type { Direction } from "./money";

export type Category = { id: string; name: string; kind: Direction; words?: RegExp };
const any = (words: string) => new RegExp(String.raw`\b(?:${words})\b`, "i");

/**
 * What payments are for, told from the words in the bank's email. The first one that has a matching word wins, so the
 * narrow ones come first: a "fuel supplier" sells fuel, and "warehouse charges" are storage, not bank charges.
 * These are fixed lists and not a job for AI, because the same words must always give the same answer.
 */
export const CATEGORIES: Category[] = [
  { id: "loan-paid", name: "Loan repayments", kind: "debit", words: any("loans?|repayments?|instal?lments?|interest") },
  {
    id: "tax",
    name: "Tax and duty",
    kind: "debit",
    words: any("tax(?:es)?|vat|paye|customs|dut(?:y|ies)|lev(?:y|ies)"),
  },
  { id: "fuel", name: "Fuel", kind: "debit", words: any("fuel|diesel|petrol|gas") },
  { id: "storage", name: "Storage", kind: "debit", words: any("warehous(?:e|es|ing)|depots?|storage|silos?") },
  {
    id: "transport",
    name: "Transport and delivery",
    kind: "debit",
    words: any("haulage|transport(?:ation)?|freight|logistics?|deliver(?:y|ies)|shipping|loading|couriers?|trucks?"),
  },
  { id: "packaging", name: "Packaging", kind: "debit", words: any("packag(?:e|es|ing)|packing|sacks?") },
  {
    id: "goods",
    name: "Goods and suppliers",
    kind: "debit",
    words: any(
      "suppl(?:y|ies|ier|iers)|vendors?|inventory|(?:re)?stock(?:ing)?|purchas(?:e|es|ing)|goods|seeds?|grains?|produce|materials?",
    ),
  },
  {
    id: "running",
    name: "Running costs",
    kind: "debit",
    words: any(
      "utilit(?:y|ies)|electricity|maintenance|repairs?|rent|salar(?:y|ies)|wages?|payroll|insurance|office|internet|airtime|subscriptions?|security|cleaning",
    ),
  },
  { id: "fees", name: "Fees and charges", kind: "debit", words: any("fees?|charges?|commissions?") },
  { id: "unclear-out", name: "Not categorised", kind: "debit" },
  { id: "loan-received", name: "Loans received", kind: "credit", words: any("loans?|disbursements?|drawdowns?") },
  { id: "refund", name: "Refunds", kind: "credit", words: any("refunds?|reversals?|reversed|returned") },
  { id: "export", name: "Exports", kind: "credit", words: any("exports?") },
  {
    id: "sales",
    name: "Sales",
    kind: "credit",
    words: any(
      "sales?|customers?|buyers?|receipts?|retail(?:ers?)?|wholesale(?:rs?)?|distributors?|merchants?|trad(?:e|ers?|ing)|proceeds|settlements?|invoices?|income|revenues?|takings|earnings|pos",
    ),
  },
  { id: "unclear-in", name: "Not categorised", kind: "credit" },
];
/** Every name once. Money that fits no category can go either way. */
export const CATEGORY_NAMES = [...new Set(CATEGORIES.map((c) => c.name))];
export const categoryById = (id: string | null | undefined) => CATEGORIES.find((c) => c.id === id);
export const categoryOf = (e: { kind: Direction; about: string | null; party: string | null }) =>
  CATEGORIES.find((c) => c.kind === e.kind && (!c.words || c.words.test(`${e.about ?? ""} ${e.party ?? ""}`)))!;
