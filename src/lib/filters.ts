import type { Filters } from "./address";
import { categoryById, categoryOf } from "./category";
import type { Entry } from "./ledger";
import { parseAmount } from "./money";
import { who } from "./rules";
import { dayOf } from "./time";

export type Query = Record<string, string | string[] | undefined>;
const one = (q: Query, k: string) => {
  const v = q[k];
  return (Array.isArray(v) ? v[0] : v)?.trim() || null;
};
const day = (s: string | null) =>
  s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s)
    ? s
    : null;

/** Reads the address. Anything that makes no sense is ignored, never an error. */
export function filtersOf(q: Query): Filters {
  const type = one(q, "type"),
    [a, b] = [day(one(q, "from")), day(one(q, "to"))];
  return {
    company: one(q, "company"),
    account: one(q, "account"),
    type: type === "credit" || type === "debit" ? type : null,
    category: categoryById(one(q, "category"))?.id ?? null,
    // Dates the wrong way round are swapped, because it is clear what was meant.
    from: a && b && a > b ? b : a,
    to: a && b && a > b ? a : b,
    q: (one(q, "q") ?? "").slice(0, 100),
    page: Math.max(1, Math.trunc(Number(one(q, "page"))) || 1),
  };
}
/** Whether a transaction fits the words typed in the search box: a reference, a name, a description or an exact amount. */
export function matches(e: Pick<Entry, "reference" | "about" | "party" | "amount">, typed: string) {
  const q = typed.trim().toLowerCase();
  if (!q) return true;
  const amount = parseAmount(q);
  return (
    (amount.ok && amount.kobo === e.amount) || [e.reference, e.about, who(e)].some((t) => t?.toLowerCase().includes(q))
  );
}
export const fits = (f: Filters, companyId: string, e: Entry) =>
  (!f.company || f.company === companyId) &&
  (!f.account || f.account === e.accountId) &&
  (!f.type || f.type === e.kind) &&
  (!f.category || f.category === categoryOf(e).id) &&
  (!f.from || dayOf(e.at) >= f.from) &&
  (!f.to || dayOf(e.at) <= f.to) &&
  matches(e, f.q);
