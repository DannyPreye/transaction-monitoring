import type { HoldReason } from "./banks/read";

/** What an import made of one email. */
export type LineResult = "posted" | "copy" | "repeat" | "held" | "failed" | "notice" | "unreadable";
/** What it is by now. One that waited may have been recorded since, or set aside by a person. */
export type Became = LineResult | "dismissed";
/** What became of each email in a file, in the order they are worth looking at. */
export const RESULTS: Record<Became, { many: string; one: string; square: string }> = {
  posted: { many: "Transactions recorded", one: "Recorded", square: "bg-water" },
  held: {
    many: "Need review",
    one: "Needs review",
    square: "bg-marker ring-1 ring-amber ring-inset",
  },
  failed: { many: "Failed payments", one: "Failed payment", square: "bg-risk" },
  copy: {
    many: "Duplicate notifications",
    one: "Duplicate notification",
    square: "bg-water/25 ring-1 ring-water ring-inset",
  },
  repeat: {
    many: "Exact copies of an email",
    one: "Exact copy of an email",
    square: "bg-card ring-1 ring-water ring-inset",
  },
  notice: { many: "Not about a payment", one: "Not about a payment", square: "bg-input/50" },
  dismissed: {
    many: "Set aside after review",
    one: "Set aside after review",
    square: "bg-muted ring-1 ring-line-strong ring-inset",
  },
  unreadable: { many: "Could not be read", one: "Could not be read", square: "bg-foreground" },
};
export const BECAME = Object.keys(RESULTS) as Became[];
/** "182 transactions recorded, 4 need review, 1 failed payment". */
export const tally = (counts: Partial<Record<Became, number>>) =>
  BECAME.filter((r) => counts[r])
    .map((r) => `${counts[r]!.toLocaleString("en-US")} ${RESULTS[r][counts[r] === 1 ? "one" : "many"].toLowerCase()}`)
    .join(", ");

/** Why an email waits, in a few words. */
export const HOLDS: Record<HoldReason, string> = {
  sender: "Sender not confirmed",
  currency: "Amount not in naira",
  amount: "Amount missing or not readable",
  status: "Not clear whether money moved",
  details: "Missing details",
  account: "Account not in the registry",
  early: "From before the opening balance",
  conflict: "Contradicts what is recorded",
};

/** What one entry of an imported file is called. */
export const ENTRY = {
  mbox: "email",
  csv: "email",
  eml: "email",
  table: "row",
  pasted: "notification",
  mailbox: "email",
};
