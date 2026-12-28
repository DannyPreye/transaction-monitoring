import { sameName } from "../registry";
import type { Bank } from "./types";

export const bankName = (bank: string | null | undefined) => bank || "Unknown bank";

export type BankRow = { domain: string; bank: string; noRefs?: boolean };
/** Whether a bank goes by this name, in any spelling, now or before it was corrected. */
export const isCalled = (b: Bank, name: string) => [b.name, ...b.also].some((n) => sameName(n, name));
/**
 * Puts together the banks of one portfolio. `named` are banks that accounts are at and that have sent no email yet, and
 * `older` are names from before a correction, each with the name now.
 */
export function banksFrom(rows: BankRow[], named: string[] = [], older: Record<string, string> = {}): Bank[] {
  const own = Map.groupBy(rows, (r) => r.bank);
  return [...new Set([...own.keys(), ...named])].map((name) => {
    const its = own.get(name) ?? [];
    return {
      name,
      also: Object.keys(older).filter((n) => older[n] === name),
      domains: its.map((r) => r.domain),
      noRefs: its.length > 0 && its.every((r) => r.noRefs),
    };
  });
}
