import type { Bank } from "./types";

/** "Withdrawal posted: ₦4,590,000.00", "Value Date: 29/12/2026 01:35 PM WAT", "Bal: ₦13,350,000.00". */
export const bankB: Bank = {
  id: "bank-b",
  name: "Bank B",
  domains: ["bank-b.example"],
  labels: {
    account: ["A/c No", "A/c", "Account", "Account No"],
    // Bank B says which way the money went in the label itself.
    moneyIn: ["Deposit received", "Deposit posted", "Deposit", "Credit posted"],
    moneyOut: ["Withdrawal posted", "Withdrawal", "Debit posted"],
    time: ["Value Date", "Transaction Date", "Date"],
    about: ["Description", "Narration", "Details", "Remarks"],
    reference: ["Txn ID", "Transaction ID", "Reference", "Ref"],
    balance: ["Bal", "Balance", "Available Balance"],
    status: ["Status", "Txn Status"],
  },
};
