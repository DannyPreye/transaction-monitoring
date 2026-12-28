import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { isCalled } from "@/lib/banks";
import { bankOf, type Parts } from "@/lib/banks/read";
import { standIn } from "@/lib/banks/stand-in";
import { limitsSchema } from "@/lib/limits";
import { addressOf, domainOf } from "@/lib/mail";
import { count, type Kobo } from "@/lib/money";
import { openingFrom, type Opening } from "@/lib/opening";
import { sameName, type Listed } from "@/lib/registry";
import { readStored } from "@/lib/stored";
import { assertLead, NotFound, Refused, type Viewer } from "./access";
import { refreshAlerts } from "./alerts";
import { addBank, bankNameInput, banksFor, domainInput, notABank } from "./banks";
import { companyNamed, ownerOf } from "./accounts";
import { limitInput, openingInput, readAgain } from "./held";
import { lock, record, together } from "./store";

/** Someone who sends transaction alerts and is not a bank this workspace knows. */
export type Sender = {
  domain: string;
  address: string;
  /** What the bank is probably called, from the list of accounts or the sender's own name. */ name: string;
  emails: number;
  /** Why this can never be a bank, if so. */ refused: string | null;
  /** None of its emails has a reference, so the app will make one for each payment. */ noRefs: boolean;
  /** An account that is here already and that its emails are about, at a bank whose address nobody has given yet. */
  waits: { company: string; bank: string; last4: string } | null;
};
/** An account that emails or a list mention, and that is not set up. */
export type Missing = {
  /** The bank's name. Empty when its sender still has to be named. */ bank: string | null;
  domain: string | null;
  last4: string;
  emails: number;
  transactions: number;
  first: Date | null;
  last: Date | null;
  moneyIn: Kobo;
  moneyOut: Kobo;
  /** What the list of accounts says about it. */ listed: Listed | null;
  /** The opening balance worked out from the first balance the bank printed. */ worked: Opening | null;
  /** An account here that ends in the same digits, at another bank. A sign of an impostor. */
  twin: { company: string; bank: string } | null;
};

/** "Bank C Alerts <alerts@bank-c.example>" is probably Bank C. */
export function likelyName(from: string) {
  const shown = from
    .replace(/<[^>]*>\s*$/, "")
    .replace(/["']/g, "")
    .trim();
  const name = shown
    .replace(
      /\b(?:e-?|transaction|customer|account)?\s*(?:alerts?|notifications?|notices?|e-?banking|no-?reply|do not reply|service|services|care|team|info)\b/gi,
      "",
    )
    .replace(/[\s|,;:-]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
  return name.includes("@") ? "" : name;
}

/** Accounts that emails or the list of accounts mention and nobody has set up yet, the busiest first. */
export async function missingFrom(db: Db, v: Viewer): Promise<{ senders: Sender[]; accounts: Missing[] }> {
  assertLead(v);
  const [house] = await db.select().from(s.institutions).where(eq(s.institutions.id, v.institutionId));
  if (!house) throw new NotFound("That portfolio");
  const banks = await banksFor(db, house.id),
    here = await db
      .select({ bank: s.accounts.bank, last4: s.accounts.last4, company: s.companies.name })
      .from(s.accounts)
      .innerJoin(s.companies, eq(s.companies.id, s.accounts.companyId))
      .where(eq(s.accounts.institutionId, house.id)),
    rows = await db
      .select({
        sender: s.emails.sender,
        subject: s.emails.subject,
        html: s.emails.html,
        body: s.emails.body,
        sentAt: s.emails.sentAt,
        row: s.emails.row,
        unproven: s.emails.unproven,
      })
      .from(s.emails)
      .where(
        and(
          eq(s.emails.institutionId, house.id),
          eq(s.emails.result, "held"),
          inArray(s.emails.reason, ["account", "sender"]),
          // One that may be a fake is no reason to add a bank or an account.
          eq(s.emails.unproven, false),
        ),
      );
  type Group = { bank: string | null; domain: string | null; last4: string; emails: number; parts: Parts[] };
  const groups = new Map<string, Group>(),
    senders = new Map<string, Sender>(),
    readings = rows.map((row) => readStored(row, banks));
  for (const { sender, parts } of readings) {
    const domain = parts.bank ? null : domainOf(sender);
    if (!domain) continue;
    const had = senders.get(domain);
    if (had) {
      had.emails++;
      had.noRefs &&= !parts.reference;
    } else
      senders.set(domain, {
        domain,
        address: addressOf(sender),
        name: likelyName(sender),
        emails: 1,
        refused: notABank(domain, house.domain),
        noRefs: !parts.reference,
        waits: null,
      });
  }
  /** Banks that accounts are at, and that nobody has given an address for. */
  const silent = new Set(banks.filter((b) => !b.domains.length).map((b) => b.name));
  for (const { sender, parts, failed } of readings) {
    const { bank, last4 } = parts,
      domain = bank ? null : domainOf(sender),
      from = domain ? senders.get(domain)! : null;
    if (from?.noRefs) parts.reference = standIn(parts);
    const waits = from && !from.refused && here.find((a) => a.last4 === last4 && silent.has(a.bank));
    if (waits) {
      from.waits = waits;
      from.name = waits.bank;
      continue;
    }
    // Forwarded by a stranger, about an account that is here: that is for the page of waiting emails.
    if (!last4 || (bank && here.some((a) => a.bank === bank && a.last4 === last4))) continue;
    const key = `${bank ?? `@${domain}`}|${last4}`,
      group = groups.get(key) ?? { bank, domain, last4, emails: 0, parts: [] };
    group.emails++;
    // A payment that failed moved no money, so it is no part of any figure.
    if (!failed) group.parts.push(parts);
    groups.set(key, group);
  }

  // What the list says is matched by the last four digits and the bank. One whose name differs is not matched.
  const called = (name: string) => banks.find((b) => isCalled(b, name))?.name ?? name,
    left = house.listed.filter((l) => !here.some((a) => a.last4 === l.last4 && sameName(a.bank, called(l.bank)))),
    used = new Set<Listed>(),
    match = (g: { bank: string | null; domain: string | null; last4: string }) => {
      const same = left.filter((l) => l.last4 === g.last4 && !used.has(l)),
        name = g.bank ?? senders.get(g.domain!)?.name ?? "",
        found =
          same.find((l) => sameName(called(l.bank), called(name))) ?? (!g.bank && same.length === 1 ? same[0] : null);
      if (found) used.add(found);
      return found ?? null;
    };
  const accounts = [...groups.values()]
    .sort((a, b) => b.emails - a.emails)
    .map((g): Missing => {
      const once = new Map(g.parts.filter((p) => p.reference && p.amount && p.kind).map((p) => [p.reference, p])),
        times = g.parts.flatMap((p) => (p.occurredAt ? [p.occurredAt.getTime()] : [])),
        sum = (kind: Parts["kind"]) =>
          [...once.values()].reduce((a, p) => a + (p.kind === kind ? (p.amount ?? 0) : 0), 0),
        listed = match(g),
        twin = g.bank ? undefined : here.find((a) => a.last4 === g.last4);
      if (listed && g.domain) senders.get(g.domain)!.name = listed.bank;
      return {
        bank: g.bank,
        domain: g.domain,
        last4: g.last4,
        emails: g.emails,
        transactions: once.size,
        first: times.length ? new Date(Math.min(...times)) : null,
        last: times.length ? new Date(Math.max(...times)) : null,
        moneyIn: sum("credit"),
        moneyOut: sum("debit"),
        listed,
        worked: openingFrom(g.parts),
        twin: twin ? { company: twin.company, bank: twin.bank } : null,
      };
    });
  // Listed, with no emails yet.
  for (const listed of left.filter((l) => !used.has(l)))
    accounts.push({
      bank: called(listed.bank),
      domain: null,
      last4: listed.last4,
      emails: 0,
      transactions: 0,
      first: null,
      last: null,
      moneyIn: 0,
      moneyOut: 0,
      listed,
      worked: null,
      twin: null,
    });
  return { senders: [...senders.values()].sort((a, b) => b.emails - a.emails), accounts };
}

/** Keeps the accounts from a README, so that the form can fill itself in. A newer list wins over an older one. */
export async function keepList(db: Db, v: Viewer, listed: Listed[]) {
  assertLead(v);
  if (!listed.length) return;
  await together(db, async (tx) => {
    const house = await lock(tx, v.institutionId),
      older = house.listed.filter((o) => !listed.some((l) => l.last4 === o.last4 && sameName(l.bank, o.bank)));
    await tx
      .update(s.institutions)
      .set({ listed: [...listed, ...older].slice(0, 500) })
      .where(eq(s.institutions.id, house.id));
  });
}

const row = z.object({
  /** The bank's name. Empty for a new sender, which has its own name field. */
  bank: z.string().trim().max(80).optional(),
  domain: z.string().max(200).optional(),
  last4: z.string().regex(/^\d{4}$/, "Enter the last four digits."),
  company: z
    .string("Enter the company's name.")
    .trim()
    .min(1, "Enter the company's name.")
    .max(120, "Use 120 characters or fewer."),
  opening: openingInput,
  openedOn: z.iso.date("Choose a date."),
  floor: limitInput,
  large: limitInput,
});
export const setUpInput = z.object({
  /** What each new sender's bank is called, by the sender's domain. */
  senders: z
    .record(
      z.string(),
      z.object({
        domain: domainInput,
        name: bankNameInput,
        /** Ticked for a sender whose account is here already. */ trust: z.string().optional(),
      }),
    )
    .default({}),
  accounts: z.record(z.string(), row).default({}),
});

/** "accounts.0.company" and so on, from a form, as what `setUpInput` expects. */
export function nested(flat: Record<string, unknown>) {
  const out: Record<"senders" | "accounts", Record<string, Record<string, unknown>>> = { senders: {}, accounts: {} };
  for (const [name, value] of Object.entries(flat)) {
    const [, list, n, field] = /^(senders|accounts)\.(\d{1,4})\.([a-z0-9]{1,20})$/i.exec(name) ?? [];
    if (list) (out[list as "senders" | "accounts"][n] ??= {})[field] = value;
  }
  return out;
}

/**
 * Adds several banks, companies and accounts in one step, then reads the emails that were waiting for them. All of it
 * is saved, or none of it is. A person has seen every line of it: nothing from an email or a list is added by itself.
 */
export async function setUp(db: Db, v: Viewer, raw: unknown) {
  assertLead(v);
  const x = setUpInput.parse(raw),
    rows = Object.entries(x.accounts),
    // Only the senders of accounts that were ticked, and the ones ticked themselves.
    trusted = Object.values(x.senders).filter((from) => from.trust || rows.some(([, r]) => r.domain === from.domain));
  if (!rows.length && !trusted.length) throw new Refused("Tick at least one account to add.");
  return together(db, async (tx) => {
    const house = await lock(tx, v.institutionId),
      named = new Map<string, string>(),
      wrong = (n: string, field: string, message: string) =>
        new z.ZodError([{ code: "custom", path: ["accounts", n, field], message, input: undefined }]);
    if (trusted.length) {
      const { senders } = await missingFrom(tx, v);
      for (const { domain, name } of trusted)
        named.set(
          domain,
          await addBank(tx, house, name, domain, senders.find((from) => from.domain === domain)?.noRefs),
        );
    }
    const banks = await banksFor(tx, house.id),
      added = new Map<string, string>(),
      companies = new Map<string, string>();
    for (const [n, r] of rows) {
      const bank =
        (r.domain && (named.get(r.domain) ?? bankOf(`x@${r.domain}`, banks)?.name)) ||
        banks.find((b) => r.bank && isCalled(b, r.bank))?.name ||
        r.bank;
      if (!bank) throw new Refused("One of these accounts has no bank. Reload this page first.");
      const key = `${bank}|${r.last4}`,
        twice = added.get(key),
        owner = await ownerOf(tx, house.id, bank, r.last4);
      // One bank can write from two addresses. The account is still one.
      if (twice !== undefined && twice === r.company.toLowerCase()) continue;
      if (owner) throw wrong(n, "company", `This account already belongs to ${owner.name}.`);
      let companyId = (await companyNamed(tx, house.id, r.company))?.id;
      if (!companyId)
        [{ id: companyId }] = await tx
          .insert(s.companies)
          .values({
            institutionId: house.id,
            name: r.company,
            limits: limitsSchema.parse({ floor: r.floor, large: r.large }),
          })
          .returning({ id: s.companies.id });
      await tx.insert(s.accounts).values({
        institutionId: house.id,
        companyId,
        bank,
        last4: r.last4,
        opening: r.opening,
        openedOn: r.openedOn,
      });
      added.set(key, r.company.toLowerCase());
      companies.set(companyId, r.company);
    }
    const again = await readAgain(tx, house);
    await refreshAlerts(tx, [...new Set([...companies.keys(), ...again.companies])]);
    await record(
      tx,
      v,
      "account",
      [
        added.size && `Set up ${count(added.size, "account")} for ${[...companies.values()].join(", ")}`,
        named.size && `Trusted ${[...named].map(([domain, bank]) => `${domain} as ${bank}'s`).join(", ")}`,
        `${count(again.read, "notification")} read again`,
      ]
        .filter(Boolean)
        .join(". "),
    );
    return { accounts: added.size, companies: companies.size, read: again.read };
  });
}
