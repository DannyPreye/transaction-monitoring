import { bankA } from "./bank-a";
import { bankB } from "./bank-b";
import type { Bank } from "./types";

type Labels = Required<Bank["labels"]>;
const also = (part: keyof Labels, more: string[]) => [
  ...new Set([...(bankA.labels[part] ?? []), ...(bankB.labels[part] ?? []), ...more]),
];

/** The words banks commonly use, for a bank that a person adds. Capitals and punctuation do not matter. */
export const COMMON: Labels = {
  account: also("account", ["Acct No", "Acct Number", "A/c Number", "Acc", "Acc No", "Ac", "Account Ending"]),
  kind: also("kind", ["Txn Type", "Trans Type", "Transaction", "Alert Type", "Debit/Credit", "Credit/Debit", "DR/CR"]),
  amount: also("amount", [
    "Amt",
    "Txn Amount",
    "Trans Amount",
    "Amount (NGN)",
    "Amount NGN",
    "Transaction Value",
    "Sum",
  ]),
  moneyIn: also("moneyIn", [
    "Credit",
    "Credited",
    "Credit Amount",
    "Amount Credited",
    "Money In",
    "Received",
    "Inflow",
  ]),
  moneyOut: also("moneyOut", ["Debit", "Debited", "Debit Amount", "Amount Debited", "Money Out", "Paid", "Outflow"]),
  time: also("time", [
    "Transaction Date and Time",
    "Date and Time",
    "Date & Time",
    "Transaction Time",
    "Time of Transaction",
    "Time",
    "Txn Date",
    "Trans Date",
    "Posted On",
    "Posting Date",
    "When",
  ]),
  about: also("about", [
    "Transaction Details",
    "Transaction Description",
    "Transaction Narration",
    "Payment Details",
    "Narrative",
    "Desc",
    "Purpose",
    "Particulars",
    "Memo",
    "For",
  ]),
  reference: also("reference", [
    "Reference Number",
    "Reference No",
    "Ref No",
    "Ref Number",
    "Transaction Ref",
    "Transaction No",
    "Txn Ref",
    "Trans ID",
    "Trans Ref",
    "Payment Reference",
    "Session ID",
    "Trace ID",
  ]),
  balance: also("balance", [
    "Avail Bal",
    "Available Bal",
    "Avail Balance",
    "Account Balance",
    "Acct Bal",
    "New Balance",
    "Closing Balance",
    "Ledger Balance",
    "Book Balance",
    "Balance After Transaction",
  ]),
  status: also("status", ["Trans Status", "Payment Status", "State"]),
};
