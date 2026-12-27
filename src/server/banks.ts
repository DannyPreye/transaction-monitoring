import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { banksWith } from "@/lib/banks";
import { bankOf } from "@/lib/banks/read";
import type { Bank } from "@/lib/banks/types";
import { sameName } from "@/lib/registry";
import { Refused } from "./access";

/** Every bank this institution knows: the ones built in, and the ones its people added. */
export const banksFor = async (db: Db, institutionId: string): Promise<Bank[]> =>
  banksWith(
    await db
      .select({ domain: s.banks.domain, bank: s.banks.bank })
      .from(s.banks)
      .where(eq(s.banks.institutionId, institutionId))
      .orderBy(asc(s.banks.createdAt)),
  );

/** Anyone can open an address here, so an email from one can never prove that a bank sent it. */
const ANYONES =
  /^(?:.+\.)?(?:gmail|googlemail|yahoo|ymail|rocketmail|outlook|hotmail|live|msn|icloud|me|aol|gmx|mail|email|zoho|zohomail|yandex|proton|protonmail|pm|tutanota|fastmail)\.[a-z]{2,3}(?:\.[a-z]{2})?$/;
/** Why this address can never be a bank's, if so. */
export const notABank = (domain: string, ownDomain: string) =>
  ANYONES.test(domain)
    ? `Anyone can have an address at ${domain}, so emails from it cannot be trusted as a bank's.`
    : domain === ownDomain || domain.endsWith(`.${ownDomain}`)
      ? `${domain} is your own organisation, not a bank.`
      : null;

export const domainInput = z
  .string("Enter the address the alerts come from.")
  .trim()
  .toLowerCase()
  .transform((said) => said.replace(/^.*@/, "").replace(/>$/, ""))
  .refine(
    (d) => d.length <= 200 && /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(d),
    "Enter the address the alerts come from, such as alerts@bank.com.",
  );
export const bankNameInput = z
  .string("Enter the bank's name.")
  .trim()
  .min(2, "Enter the bank's name.")
  .max(80, "Use 80 characters or fewer.");

/**
 * Says that a bank writes from this address, and gives back how the bank is known here. The name of a bank that is
 * here already, in any spelling, means that bank.
 */
export async function addBank(tx: Db, house: { id: string; domain: string }, name: string, domain: string) {
  const wrong = notABank(domain, house.domain);
  if (wrong) throw new Refused(wrong);
  const banks = await banksFor(tx, house.id),
    owner = bankOf(`x@${domain}`, banks),
    named = banks.find((b) => sameName(b.name, name));
  if (owner && owner !== named) throw new Refused(`Emails from ${domain} already count as ${owner.name}'s.`);
  const bank = named?.id ?? name;
  if (!owner) await tx.insert(s.banks).values({ institutionId: house.id, domain, bank });
  return bank;
}
