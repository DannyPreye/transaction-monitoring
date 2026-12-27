/** What the register is narrowed down to. It lives in the address, so a view can be shared and Back works. */
export type Filters = {
  company: string | null;
  account: string | null;
  type: "credit" | "debit" | null;
  category: string | null;
  from: string | null;
  to: string | null;
  q: string;
  page: number;
};
export const addressFor = (f: Partial<Filters>, path = "/transactions") => {
  const p = new URLSearchParams();
  for (const k of ["company", "account", "type", "category", "from", "to", "q"] as const) if (f[k]) p.set(k, f[k]);
  if (f.page && f.page > 1) p.set("page", String(f.page));
  const s = p.toString();
  return s ? `${path}?${s}` : path;
};
export const anyFilter = (f: Filters) => !!(f.company || f.account || f.type || f.category || f.from || f.to || f.q);
