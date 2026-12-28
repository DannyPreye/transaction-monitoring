import { and, count, eq, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { bankName } from "@/lib/banks";
import { limitsSchema } from "@/lib/limits";
import { count as many, naira } from "@/lib/money";
import type { AccountHere } from "@/lib/table";
import { dayText, startOf } from "@/lib/time";
import { assertLead, companyFor, isId, NotFound, Refused, type Viewer } from "./access";
import { refreshAlerts } from "./alerts";
import { addBank, bankNameInput, banksFor, domainInput, nameHere } from "./banks";
import { limitInput, openingInput, readAgain } from "./held";
import { assertMayRemove } from "./shared";
import { lock, record, together } from "./store";

const companyName = z
  .string("Enter the company's name.")
  .trim()
  .min(1, "Enter the company's name.")
  .max(120, "Use 120 characters or fewer.");
export const accountInput = z
  .object({
    /** An existing company, or "new". */ companyId: z.string("Choose a company."),
    companyName: z.string().trim().max(120, "Use 120 characters or fewer.").optional(),
    /** A bank that is here, or "new". */ bank: z.string("Choose a bank.").min(1, "Choose a bank."),
    bankName: z.string().optional(),
    bankFrom: z.string().optional(),
    last4: z
      .string("Enter four digits.")
      .trim()
      .regex(/^\d{4}$/, "Enter the last four digits."),
    opening: openingInput,
    openedOn: z.iso.date("Choose a date."),
    floor: limitInput,
    large: limitInput,
  })
  .superRefine((x, ctx) => {
    if (x.bank === "new")
      for (const [name, check] of [
        ["bankName", bankNameInput],
        // Nobody has to know it. The app asks when the first email comes in, and tables need none.
        ...(x.bankFrom?.trim() ? [["bankFrom", domainInput] as const] : []),
      ] as const) {
        const wrong = check.safeParse(x[name]).error?.issues[0].message;
        if (wrong) ctx.addIssue({ code: "custom", path: [name], message: wrong });
      }
    if (x.companyId !== "new") {
      if (!isId(x.companyId)) ctx.addIssue({ code: "custom", path: ["companyId"], message: "Choose a company." });
    } else if (!x.companyName)
      ctx.addIssue({ code: "custom", path: ["companyName"], message: "Enter the company's name." });
  });

/** The company with this name, in any capitals. */
export async function companyNamed(tx: Db, institutionId: string, name: string) {
  const [had] = await tx
    .select({ id: s.companies.id, name: s.companies.name })
    .from(s.companies)
    .where(and(eq(s.companies.institutionId, institutionId), eq(sql`lower(${s.companies.name})`, name.toLowerCase())));
  return had ?? null;
}
/** Whose account this is, if it is here. */
export async function ownerOf(tx: Db, institutionId: string, bank: string, last4: string) {
  const [taken] = await tx
    .select({ id: s.companies.id, name: s.companies.name })
    .from(s.accounts)
    .innerJoin(s.companies, eq(s.companies.id, s.accounts.companyId))
    .where(and(eq(s.accounts.institutionId, institutionId), eq(s.accounts.bank, bank), eq(s.accounts.last4, last4)));
  return taken ?? null;
}
const wrong = (field: string, message: string) =>
  new z.ZodError([{ code: "custom", path: [field], message, input: undefined }]);

/** Adds a bank account, with a new company or bank if needed, then reads the emails that were waiting for it again. */
export async function addAccount(db: Db, v: Viewer, raw: unknown) {
  assertLead(v);
  const x = accountInput.parse(raw);
  return together(db, async (tx) => {
    const house = await lock(tx, v.institutionId);
    let bank = x.bank;
    if (bank === "new") {
      const name = bankNameInput.parse(x.bankName);
      bank = x.bankFrom?.trim()
        ? await addBank(tx, house, name, domainInput.parse(x.bankFrom))
        : await nameHere(tx, house.id, name);
    } else if (!(await banksFor(tx, house.id)).some((b) => b.name === bank)) throw wrong("bank", "Choose a bank.");
    const taken = await ownerOf(tx, v.institutionId, bank, x.last4);
    if (taken)
      throw wrong("last4", `The ${bankName(bank)} account ending ${x.last4} already belongs to ${taken.name}.`);
    let company: { id: string; name: string };
    if (x.companyId === "new") {
      if (await companyNamed(tx, v.institutionId, x.companyName!))
        throw wrong("companyName", `${x.companyName} is already here. Open it to add another bank account.`);
      [company] = await tx
        .insert(s.companies)
        .values({
          institutionId: v.institutionId,
          name: x.companyName!,
          limits: limitsSchema.parse({ floor: x.floor, large: x.large }),
        })
        .returning({ id: s.companies.id, name: s.companies.name });
    } else company = await companyFor(tx, v, x.companyId);
    await tx.insert(s.accounts).values({
      institutionId: v.institutionId,
      companyId: company.id,
      bank,
      last4: x.last4,
      opening: x.opening,
      openedOn: x.openedOn,
    });
    const { read, companies } = await readAgain(tx, house);
    await refreshAlerts(tx, [...new Set([company.id, ...companies])]);
    await record(
      tx,
      v,
      "account",
      `Added ${company.name}'s ${bankName(bank)} account ending ${x.last4}, opening at ${naira(x.opening)}${read ? `. ${many(read, "notification")} read again` : ""}`,
      company.id,
    );
    return { companyId: company.id, company: company.name, read };
  });
}

/** One bank account in the portfolio that is open, with the name of its company. */
async function oneAccount(tx: Db, v: Viewer, id: unknown) {
  assertLead(v);
  if (!isId(id)) throw new NotFound("That account");
  const [a] = await tx
    .select({
      id: s.accounts.id,
      companyId: s.accounts.companyId,
      company: s.companies.name,
      bank: s.accounts.bank,
      last4: s.accounts.last4,
      opening: s.accounts.opening,
      openedOn: s.accounts.openedOn,
    })
    .from(s.accounts)
    .innerJoin(s.companies, eq(s.companies.id, s.accounts.companyId))
    .where(and(eq(s.accounts.id, id), eq(s.accounts.institutionId, v.institutionId)));
  if (!a) throw new NotFound("That account");
  return a;
}
/** The account a file is for, when somebody chose one before loading it. */
export async function accountHere(db: Db, v: Viewer, id: unknown): Promise<AccountHere | undefined> {
  if (!id) return undefined;
  const { company, bank, last4 } = await oneAccount(db, v, id);
  return { company, bank, last4 };
}

/* ---- Corrections ---- */
export async function renameCompany(db: Db, v: Viewer, id: unknown, raw: unknown) {
  assertLead(v);
  const { name } = z.object({ name: companyName }).parse(raw);
  return together(db, async (tx) => {
    await lock(tx, v.institutionId);
    const c = await companyFor(tx, v, id),
      had = await companyNamed(tx, v.institutionId, name);
    if (had && had.id !== c.id) throw wrong("name", `${had.name} is already here.`);
    if (c.name === name) return name;
    await tx.update(s.companies).set({ name }).where(eq(s.companies.id, c.id));
    // The wording of alerts names the company.
    await refreshAlerts(tx, [c.id]);
    await record(tx, v, "account", `Renamed ${c.name} to ${name}`, c.id);
    return name;
  });
}

const accountChange = z.object({ opening: openingInput, openedOn: z.iso.date("Choose a date.") });
/**
 * Corrects the balance an account starts from, or the day it is for. Payments from before that day are part of the
 * opening balance: they stop counting when the day moves on, and start to count when it moves back.
 */
export async function changeAccount(db: Db, v: Viewer, id: unknown, raw: unknown) {
  assertLead(v);
  const x = accountChange.parse(raw);
  return together(db, async (tx) => {
    const house = await lock(tx, v.institutionId),
      a = await oneAccount(tx, v, id);
    if (a.opening === x.opening && a.openedOn === x.openedOn) return { changed: false, read: 0 };
    await tx.update(s.accounts).set(x).where(eq(s.accounts.id, a.id));
    let read = 0;
    const touched = new Set([a.companyId]);
    if (a.openedOn !== x.openedOn) {
      const early = await tx
          .delete(s.transactions)
          .where(and(eq(s.transactions.accountId, a.id), lt(s.transactions.occurredAt, startOf(x.openedOn))))
          .returning({ id: s.transactions.id, emailId: s.transactions.emailId }),
        refused = await tx
          .delete(s.failedPayments)
          .where(and(eq(s.failedPayments.accountId, a.id), lt(s.failedPayments.occurredAt, startOf(x.openedOn))))
          .returning({ emailId: s.failedPayments.emailId });
      if (early.length || refused.length)
        await tx
          .update(s.emails)
          .set({
            result: "held",
            reason: "early",
            transactionId: null,
            settledBy: null,
            settledAt: null,
            settledWhy: null,
          })
          .where(
            and(
              eq(s.emails.institutionId, house.id),
              sql`(${s.emails.id} in (select jsonb_array_elements_text(${JSON.stringify([...early, ...refused].map((t) => t.emailId))}::jsonb)::uuid)
                or ${s.emails.transactionId} in (select jsonb_array_elements_text(${JSON.stringify(early.map((t) => t.id))}::jsonb)::uuid))`,
            ),
          );
      const again = await readAgain(tx, house, ["early"]);
      read = again.read;
      again.companies.forEach((c) => touched.add(c));
    }
    await refreshAlerts(tx, [...touched]);
    await record(
      tx,
      v,
      "account",
      `Changed the start of ${a.company}'s ${bankName(a.bank)} account ending ${a.last4} from ${naira(a.opening)} on ${dayText(a.openedOn)} to ${naira(x.opening)} on ${dayText(x.openedOn)}`,
      a.companyId,
    );
    return { changed: true, read };
  });
}

/** Deletes accounts with everything about them. Loading their files again brings the transactions back. */
async function forgetAccounts(tx: Db, v: Viewer, accounts: { id: string; bank: string; last4: string }[], why: string) {
  await tx.delete(s.accounts).where(
    inArray(
      s.accounts.id,
      accounts.map((a) => a.id),
    ),
  );
  for (const a of accounts) {
    const theirs = tx
      .select({ id: s.emails.id })
      .from(s.emails)
      .where(
        and(
          eq(s.emails.institutionId, v.institutionId),
          eq(sql`${s.emails.parts}->>'bank'`, a.bank),
          eq(sql`${s.emails.parts}->>'last4'`, a.last4),
        ),
      );
    // The history of imports still adds up to the files.
    await tx.update(s.importLines).set({ emailId: null, why }).where(inArray(s.importLines.emailId, theirs));
    await tx.delete(s.emails).where(inArray(s.emails.id, theirs));
  }
}
/** Removes a company with its accounts, transactions, alerts and notes, and the emails they came from. */
export async function removeCompany(db: Db, v: Viewer, id: unknown) {
  assertLead(v);
  assertMayRemove(v);
  return together(db, async (tx) => {
    await lock(tx, v.institutionId);
    const c = await companyFor(tx, v, id),
      accounts = await tx.select().from(s.accounts).where(eq(s.accounts.companyId, c.id));
    if (accounts.length) await forgetAccounts(tx, v, accounts, `Removed with ${c.name}.`);
    await tx
      .delete(s.reports)
      .where(
        and(eq(s.reports.institutionId, v.institutionId), sql`${s.reports.scope} @> ${JSON.stringify([c.id])}::jsonb`),
      );
    await tx.delete(s.insights).where(and(eq(s.insights.institutionId, v.institutionId), isNull(s.insights.companyId)));
    await tx.delete(s.companies).where(eq(s.companies.id, c.id));
    await record(tx, v, "account", `Removed ${c.name} with everything about it`);
    return c.name;
  });
}
/** Removes one bank account of a company that has more. */
export async function removeAccount(db: Db, v: Viewer, id: unknown) {
  assertLead(v);
  assertMayRemove(v);
  return together(db, async (tx) => {
    await lock(tx, v.institutionId);
    const a = await oneAccount(tx, v, id),
      [{ n }] = await tx
        .select({ n: count() })
        .from(s.accounts)
        .where(and(eq(s.accounts.companyId, a.companyId), ne(s.accounts.id, a.id)));
    if (!n) throw new Refused(`This is the only account of ${a.company}. Remove the company instead.`);
    await forgetAccounts(tx, v, [a], `Removed with ${a.company}'s account ending ${a.last4}.`);
    await refreshAlerts(tx, [a.companyId]);
    await record(
      tx,
      v,
      "account",
      `Removed ${a.company}'s ${bankName(a.bank)} account ending ${a.last4} with its transactions`,
      a.companyId,
    );
    return a;
  });
}
