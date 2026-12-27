import type { Bank } from "./types";

export const bankName = (bank: string | null | undefined) => bank || "Unknown bank";

export type BankRow = { domain: string; bank: string; noRefs?: boolean };
/** Puts together the banks of one portfolio. `named` are banks that accounts are at and that have sent no email yet. */
export function banksFrom(rows: BankRow[], named: string[] = []): Bank[] {
  const own = Map.groupBy(rows, (r) => r.bank);
  return [...new Set([...own.keys(), ...named])].map((name) => {
    const its = own.get(name) ?? [];
    return { name, domains: its.map((r) => r.domain), noRefs: its.length > 0 && its.every((r) => r.noRefs) };
  });
}
