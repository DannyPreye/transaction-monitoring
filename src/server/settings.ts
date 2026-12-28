import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { isCalled } from "@/lib/banks";
import { bankOf } from "@/lib/banks/read";
import { count } from "@/lib/money";
import { assertLead, NotFound, type Viewer } from "./access";
import { refreshAlerts } from "./alerts";
import { addBank, bankNameInput, banksFor, domainInput } from "./banks";
import { readAgain } from "./held";
import { lock, record, together } from "./store";
import { nameOfPortfolio, workspacesFor } from "./workspaces";

const wrong = (field: string, message: string) =>
  new z.ZodError([{ code: "custom", path: [field], message, input: undefined }]);
const readToo = (read: number) => (read ? `. ${count(read, "notification")} read again` : "");

/* ---- Banks ---- */
const bankInput = z.object({ name: bankNameInput, noRefs: z.string().optional() });
/**
 * Corrects what a bank is called, everywhere, and says whether its notifications ever have a reference. Its older name
 * is kept, because statements that were loaded before still use it.
 */
export async function changeBank(db: Db, v: Viewer, bank: string, raw: unknown) {
  assertLead(v);
  const x = bankInput.parse(raw),
    noRefs = !!x.noRefs;
  return together(db, async (tx) => {
    const house = await lock(tx, v.institutionId),
      banks = await banksFor(tx, house.id),
      had = banks.find((b) => b.name === bank);
    if (!had) throw new NotFound("That bank");
    const taken = banks.find((b) => b !== had && isCalled(b, x.name));
    if (taken) throw wrong("name", `${taken.name} is here already.`);
    if (x.name !== had.name) {
      await tx
        .update(s.accounts)
        .set({ bank: x.name })
        .where(and(eq(s.accounts.institutionId, house.id), eq(s.accounts.bank, had.name)));
      await tx
        .update(s.banks)
        .set({ bank: x.name })
        .where(and(eq(s.banks.institutionId, house.id), eq(s.banks.bank, had.name)));
      await tx
        .update(s.emails)
        .set({ parts: sql`jsonb_set(${s.emails.parts}, '{bank}', to_jsonb(${x.name}::text))` })
        .where(and(eq(s.emails.institutionId, house.id), eq(sql`${s.emails.parts}->>'bank'`, had.name)));
      const older = Object.fromEntries(
        [...Object.keys(house.bankAliases).filter((n) => house.bankAliases[n] === had.name), had.name]
          .filter((n) => n !== x.name)
          .map((n) => [n, x.name]),
      );
      const others = Object.entries(house.bankAliases).filter(([n, now]) => now !== had.name && n !== x.name);
      await tx
        .update(s.institutions)
        .set({ bankAliases: { ...Object.fromEntries(others), ...older } })
        .where(eq(s.institutions.id, house.id));
    }
    let read = 0;
    if (had.domains.length && noRefs !== had.noRefs) {
      await tx
        .update(s.banks)
        .set({ noRefs })
        .where(and(eq(s.banks.institutionId, house.id), eq(s.banks.bank, x.name)));
      const again = await readAgain(tx, house, ["details"]);
      read = again.read;
      await refreshAlerts(tx, again.companies);
    }
    const said = [
      x.name !== had.name && `Renamed the bank ${had.name} to ${x.name}`,
      had.domains.length > 0 &&
        noRefs !== had.noRefs &&
        `Set ${x.name}'s notifications to ${noRefs ? "have no references" : "have references"}`,
    ].filter(Boolean);
    if (said.length) {
      // The wording of alerts may name the bank.
      const theirs = await tx
        .selectDistinct({ id: s.accounts.companyId })
        .from(s.accounts)
        .where(and(eq(s.accounts.institutionId, house.id), eq(s.accounts.bank, x.name)));
      await refreshAlerts(
        tx,
        theirs.map((c) => c.id),
      );
      await record(tx, v, "bank", `${said.join(". ")}${readToo(read)}`);
    }
    return { name: x.name, read };
  });
}

/** Says that a bank writes from an address, and reads what was waiting for that. A bank that is new here is added. */
export async function addAddress(db: Db, v: Viewer, raw: unknown) {
  assertLead(v);
  const x = z.object({ bank: bankNameInput, address: domainInput }).parse(raw);
  return together(db, async (tx) => {
    const house = await lock(tx, v.institutionId),
      name = await addBank(tx, house, x.bank, x.address),
      { read, companies } = await readAgain(tx, house);
    await refreshAlerts(tx, companies);
    await record(tx, v, "bank", `Trusted ${x.address} as ${name}'s${readToo(read)}`);
    return { name, read };
  });
}
/** Stops trusting an address. What was recorded from it stays, and new emails from it wait for a person. */
export async function removeAddress(db: Db, v: Viewer, domain: unknown) {
  assertLead(v);
  return together(db, async (tx) => {
    const house = await lock(tx, v.institutionId),
      [had] = await tx
        .delete(s.banks)
        .where(and(eq(s.banks.institutionId, house.id), eq(s.banks.domain, String(domain))))
        .returning({ bank: s.banks.bank, domain: s.banks.domain });
    if (!had) throw new NotFound("That address");
    await record(tx, v, "bank", `Stopped trusting ${had.domain} as ${had.bank}'s`);
    return had;
  });
}

/* ---- The portfolio itself ---- */
/** Its name, and the email address of the organisation, whose own people's forwarded alerts are trusted. */
export async function changePortfolio(db: Db, v: Viewer, raw: unknown) {
  assertLead(v);
  const x = z
    .object({ name: nameOfPortfolio, domain: v.own ? z.undefined().optional() : domainInput })
    .parse(v.own ? { name: (raw as { name?: unknown }).name } : raw);
  return together(db, async (tx) => {
    const house = await lock(tx, v.institutionId),
      domain = x.domain ?? house.domain,
      others = (await workspacesFor(tx, v)).filter((w) => w.id !== house.id);
    if (others.some((w) => w.name.toLowerCase() === x.name.toLowerCase()))
      throw wrong("name", "You already have a portfolio with this name.");
    const bank = domain !== house.domain && bankOf(`x@${domain}`, await banksFor(tx, house.id));
    if (bank) throw wrong("domain", `${bank.name} writes from this address.`);
    if (x.name === house.name && domain === house.domain) return { name: house.name, read: 0 };
    await tx.update(s.institutions).set({ name: x.name, domain }).where(eq(s.institutions.id, house.id));
    let read = 0;
    if (domain !== house.domain) {
      // The portfolios its people made for themselves take the address from here.
      await tx
        .update(s.institutions)
        .set({ domain })
        .where(
          inArray(
            s.institutions.ownerId,
            tx.select({ id: s.user.id }).from(s.user).where(eq(s.user.institutionId, house.id)),
          ),
        );
      const again = await readAgain(tx, { id: house.id, domain });
      read = again.read;
      await refreshAlerts(tx, again.companies);
    }
    await record(
      tx,
      v,
      "workspace",
      [
        x.name !== house.name && `Renamed the portfolio to ${x.name}`,
        domain !== house.domain && `Changed the organisation's email address from ${house.domain} to ${domain}`,
      ]
        .filter(Boolean)
        .join(". ") + readToo(read),
    );
    return { name: x.name, read };
  });
}
/** What the settings page shows about the portfolio that is open. */
export async function portfolioHere(db: Db, v: Viewer) {
  assertLead(v);
  const [house] = await db
    .select({ name: s.institutions.name, domain: s.institutions.domain })
    .from(s.institutions)
    .where(eq(s.institutions.id, v.institutionId));
  if (!house) throw new NotFound("That portfolio");
  return house;
}
