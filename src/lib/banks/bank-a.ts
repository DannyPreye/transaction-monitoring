import type { Bank } from "./types";

/** "Transaction Type: DEBIT", "Amount: NGN 3,400,000.00", "Narration: Transfer to Fuel supplier". */
export const bankA: Bank = {
  id: "bank-a",
  name: "Bank A",
  domains: ["bank-a.example"],
  labels: {
    account: ["Account", "Account Number", "Account No", "Acct"],
    kind: ["Transaction Type", "Type"],
    amount: ["Amount", "Transaction Amount"],
    time: ["Transaction Date", "Date", "Value Date", "Date/Time"],
    about: ["Narration", "Description", "Details", "Remarks"],
    reference: ["Reference", "Ref", "Transaction ID", "Transaction Reference"],
    balance: ["Available Balance", "Balance", "Current Balance"],
    status: ["Status", "Transaction Status"],
  },
};
