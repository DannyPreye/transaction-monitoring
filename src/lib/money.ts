/** Money is whole kobo everywhere, so no sum is ever rounded. */
export type Kobo = number;
export type Direction = "credit" | "debit";

/** The codes of other currencies that turn up in bank alerts. */
export const OTHER_CURRENCIES = "USD|EUR|GBP|GHS|ZAR|KES|XOF|XAF|CNY|JPY|INR|AED|CAD|AUD|CHF|EGP|TZS|UGX|RWF";
const FOREIGN = new RegExp(`(?:^|[^A-Za-z])(?:${OTHER_CURRENCIES})(?![A-Za-z])|[$€£¥₹₵]`, "i");
const AMOUNT =
  /^([-−+]?) ?(?:NGN|₦|=N=|N)? ?([-−+]?) ?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?(?: ?(?:NGN|naira))?(?: ?(CR|DR))?$/i;

export type Amount =
  { ok: true; kobo: Kobo } | { ok: false; why: "currency" | "unreadable" | "not-positive" | "too-large" };
/** ₦1 trillion. No single payment is above it, and sums of amounts below it stay exact. */
const MOST = 1e14;

function parse(said: string): Amount {
  const t = said.replace(/[\s\u00a0\u2007\u202f]+/g, " ").trim();
  if (FOREIGN.test(t)) return { ok: false, why: "currency" };
  const m = AMOUNT.exec(t);
  if (!m) return { ok: false, why: "unreadable" };
  const kobo = Number(m[3].replaceAll(",", "")) * 100 + Number((m[4] ?? "").padEnd(2, "0"));
  if (kobo > MOST) return { ok: false, why: "too-large" };
  const below = /[-−]/.test(m[1] + m[2]) || m[5]?.toUpperCase() === "DR";
  return { ok: true, kobo: below ? -kobo : kobo };
}

/** Reads the amount of a payment. It is refused, never guessed, unless every character makes sense. */
export function parseAmount(said: string): Amount {
  const a = parse(said.replace(/ ?(?:CR|DR)$/i, ""));
  return a.ok && a.kobo <= 0 ? { ok: false, why: "not-positive" } : a;
}
/** Reads a balance, which may be overdrawn: "-NGN 5.00", "NGN 5.00 DR", "(NGN 5.00)" and "NGN 5.00-" are all below zero. */
export function parseBalance(said: string): Amount {
  const owed = /^\s*(?:\((.+)\)|(.*\d)\s?[-−])\s*$/.exec(said);
  return parse(owed ? `-${(owed[1] ?? owed[2]).trim()}` : said);
}

export const signed = (kind: Direction, amount: Kobo) => (kind === "credit" ? amount : -amount);

const digits = (n: number, max: number) =>
  n.toLocaleString("en-US", { maximumFractionDigits: max, minimumFractionDigits: 0 });
/** Every naira, and the kobo when there are any: ₦3,400,000. */
export function naira(kobo: Kobo) {
  const n = Math.abs(kobo),
    whole = Math.trunc(n / 100).toLocaleString("en-US"),
    rest = n % 100;
  return `${kobo < 0 ? "−" : ""}₦${whole}${rest ? `.${String(rest).padStart(2, "0")}` : ""}`;
}
/** Short, for headlines and charts: ₦3.4m, ₦238.6m, ₦1.25bn. */
export function nairaShort(kobo: Kobo) {
  const n = Math.abs(kobo) / 100,
    sign = kobo < 0 ? "−" : "";
  if (n >= 999_500_000) return `${sign}₦${digits(n / 1e9, 2)}bn`;
  if (n >= 999_500) return `${sign}₦${digits(n / 1e6, n >= 1e8 ? 1 : 2)}m`;
  if (n >= 10_000) return `${sign}₦${digits(n / 1e3, 0)}k`;
  return `${sign}₦${digits(n, 0)}`;
}
/** With a plus or minus in front, for changes. */
export const nairaChange = (kobo: Kobo, short = false) =>
  `${kobo > 0 ? "+" : ""}${short ? nairaShort(kobo) : naira(kobo)}`;
export const percent = (n: number, max = 1) => `${n < 0 ? "−" : ""}${digits(Math.abs(n), max)}%`;
export const count = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
