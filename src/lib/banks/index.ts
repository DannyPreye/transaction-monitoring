import { bankA } from "./bank-a";
import { bankB } from "./bank-b";
import { COMMON } from "./common";
import type { Bank } from "./types";

/** To add a bank with a layout of its own: write its file next to these two, then add it to this list. */
export const BANKS: Bank[] = [bankA, bankB];

export const bankById = (id: string) => BANKS.find((b) => b.id === id);
/** A bank that a person added is known by its name, so its name is its id. */
export const bankName = (id: string | null | undefined) => (id && (bankById(id)?.name ?? id)) || "Unknown bank";

/** For an email from a sender nobody has confirmed. It is read to show what it seems to say, and never recorded. */
export const ANY_BANK: Bank = { id: "", name: "Unknown bank", domains: [], labels: COMMON, common: true };

export type AddedBank = { domain: string; bank: string };
/** Every bank an institution knows: the two above, and the ones its people added. */
export function banksWith(added: AddedBank[]): Bank[] {
  const own = Map.groupBy(added, (a) => a.bank),
    domains = (bank: string) => (own.get(bank) ?? []).map((a) => a.domain);
  return [
    ...BANKS.map((b) => ({ ...b, domains: [...b.domains, ...domains(b.id)] })),
    ...[...own.keys()]
      .filter((bank) => !bankById(bank))
      .map((bank): Bank => ({ id: bank, name: bank, domains: domains(bank), labels: COMMON, common: true })),
  ];
}
