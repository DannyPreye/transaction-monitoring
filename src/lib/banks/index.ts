import { bankA } from "./bank-a";
import { bankB } from "./bank-b";
import type { Bank } from "./types";

/** To add a bank: write its file next to these two, then add it to this list. */
export const BANKS: Bank[] = [bankA, bankB];

export const bankById = (id: string) => BANKS.find((b) => b.id === id);
export const bankName = (id: string | null | undefined) => (id && bankById(id)?.name) || "Unknown bank";

const all = (pick: (b: Bank) => string[] | undefined) => [...new Set(BANKS.flatMap((b) => pick(b) ?? []))];
/** Every label from every bank. Used to show a person what an unknown sender's email seems to say. */
export const ANY_BANK: Bank = {
  id: "",
  name: "Unknown bank",
  domains: [],
  labels: {
    account: all((b) => b.labels.account),
    kind: all((b) => b.labels.kind),
    amount: all((b) => b.labels.amount),
    moneyIn: all((b) => b.labels.moneyIn),
    moneyOut: all((b) => b.labels.moneyOut),
    time: all((b) => b.labels.time),
    about: all((b) => b.labels.about),
    reference: all((b) => b.labels.reference),
    balance: all((b) => b.labels.balance),
    status: all((b) => b.labels.status),
  },
};
