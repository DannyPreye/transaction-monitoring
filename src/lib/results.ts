import type { HoldReason } from "./banks/read";

export type LineResult = "posted" | "copy" | "repeat" | "held" | "failed" | "notice" | "unreadable";
/** What became of each email in a file, in the order they are worth looking at. */
export const RESULTS: Record<LineResult, { many: string; one: string; square: string }> = {
  posted: { many: "New transactions", one: "New transaction", square: "bg-water" },
  held: {
    many: "Waiting for a decision",
    one: "Waiting for a decision",
    square: "bg-marker ring-1 ring-amber ring-inset",
  },
  failed: { many: "Refused by the bank", one: "Refused by the bank", square: "bg-risk" },
  copy: {
    many: "Same payment, sent again",
    one: "Same payment, sent again",
    square: "bg-water/25 ring-1 ring-water ring-inset",
  },
  repeat: { many: "Exact copies", one: "Exact copy", square: "bg-card ring-1 ring-water ring-inset" },
  notice: { many: "Not about a payment", one: "Not about a payment", square: "bg-input/50" },
  unreadable: { many: "Could not be read", one: "Could not be read", square: "bg-foreground" },
};
export const LINE_RESULTS = Object.keys(RESULTS) as LineResult[];

/** Why an email waits, in a few words. */
export const HOLDS: Record<HoldReason, string> = {
  sender: "Nobody has confirmed who sent it",
  currency: "The amount is not in naira",
  amount: "The amount cannot be read",
  status: "It is not clear whether money moved",
  details: "Something is missing",
  account: "The account is not known here",
  early: "It is from before the opening balance",
  conflict: "It disagrees with what is recorded",
};
