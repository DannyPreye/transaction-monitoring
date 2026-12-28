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
/** One bank account, as a form gives it. */
const bankAccount = z.object({
  /** A bank that is here, or "new". */ bank: z.string("Choose a bank.").min(1, "Choose a bank."),
  bankName: z.string().optional(),
  bankFrom: z.string().optional(),
  last4: z
    .string("Enter four digits.")
    .trim()
    .regex(/^\d{4}$/, "Enter the last four digits."),
  opening: openingInput,
  openedOn: z.iso.date("Choose a date."),
});
type BankAccount = z.infer<typeof bankAccount>;
function checkBank(x: BankAccount, ctx: z.RefinementCtx) {
  if (x.bank !== "new") return;
  for (const [name, check] of [
    ["bankName", bankNameInput],
    // Nobody has to know it. The app asks when the first email comes in, and tables need none.
    ...(x.bankFrom?.trim() ? [["bankFrom", domainInput] as const] : []),
  ] as const) {
    const wrong = check.safeParse(x[name]).error?.issues[0].message;
    if (wrong) ctx.addIssue({ code: "custom", path: [name], message: wrong });
  }
}
export const accountInput = bankAccount
  .extend({
    /** An existing company, or "new". */ companyId: z.string("Choose a company."),
    companyName: z.string().trim().max(120, "Use 120 characters or fewer.").optional(),
    floor: limitInput,
    large: limitInput,
  })
  .superRefine((x, ctx) => {
    checkBank(x, ctx);
    if (x.companyId !== "new") {
      if (!isId(x.companyId)) ctx.addIssue({ code: "custom", path: ["companyId"], message: "Choose a company." });
    } else if (!x.companyName)
      ctx.addIssue({ code: "custom", path: ["companyName"], message: "Enter the company's name." });
  });
export const companyInput = z.object({
  companyName,
  /** By their place in the form, so that what is wrong shows beside the right one. */
  accounts: z
    .record(z.string(), bankAccount.superRefine(checkBank))
    .refine((all) => Object.keys(all).length > 0, "Add its bank account."),
  floor: limitInput,
  large: limitInput,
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
const wrong = (field: string | string[], message: string) =>
  new z.ZodError([{ code: "custom", path: [field].flat(), message, input: undefined }]);

type House = Awaited<ReturnType<typeof lock>>;
/** Which bank an account is at. One that is new here is remembered, with its address if that was given. */
async function bankFor(tx: Db, house: House, x: BankAccount, at: string[]) {
  if (x.bank === "new") {
    const name = bankNameInput.parse(x.bankName);
    return x.bankFrom?.trim() ? addBank(tx, house, name, domainInput.parse(x.bankFrom)) : nameHere(tx, house.id, name);
  }
  if (!(await banksFor(tx, house.id)).some((b) => b.name === x.bank)) throw wrong([...at, "bank"], "Choose a bank.");
  return x.bank;
}
async function newCompany(tx: Db, house: House, name: string, { floor, large }: { floor: unknown; large: unknown }) {
  if (await companyNamed(tx, house.id, name))
    throw wrong("companyName", `${name} is already here. Open it to add another bank account.`);
  const [made] = await tx
    .insert(s.companies)
    .values({ institutionId: house.id, name, limits: limitsSchema.parse({ floor, large }) })
    .returning({ id: s.companies.id, name: s.companies.name });
  return made;
}
/**
 * Gives a company its bank accounts, then reads the emails that were waiting for them again. `at` is where each one is
 * in the form, so that a problem shows beside it.
 */
async function giveAccounts(
  tx: Db,
  v: Viewer,
  house: House,
  company: { id: string; name: string },
  accounts: { x: BankAccount; at: string[] }[],
) {
  const added = new Map<string, string>();
  for (const [i, { x, at }] of accounts.entries()) {
    const bank = await bankFor(tx, house, x, at),
      name = `${bankName(bank)} account ending ${x.last4}`,
      taken = await ownerOf(tx, house.id, bank, x.last4);
    if (taken)
      throw wrong(
        [...at, "last4"],
        added.has(name) ? `The ${name} is in this form twice.` : `The ${name} already belongs to ${taken.name}.`,
      );
    await tx.insert(s.accounts).values({
      institutionId: house.id,
      companyId: company.id,
      bank,
      last4: x.last4,
      opening: x.opening,
      openedOn: x.openedOn,
      // Pages list them in the order they were typed in.
      createdAt: sql`now() + ${i}::int * interval '1 millisecond'`,
    });
    added.set(name, `${name}, opening at ${naira(x.opening)}`);
  }
  const { read, companies } = await readAgain(tx, house);
  await refreshAlerts(tx, [...new Set([company.id, ...companies])]);
  await record(
    tx,
    v,
    "account",
    `Added ${company.name}'s ${[...added.values()].join(", and ")}${read ? `. ${many(read, "notification")} read again` : ""}`,
    company.id,
  );
  return { companyId: company.id, company: company.name, read };
}

/** Adds a bank account, for a company that is here or for a new one. */
export async function addAccount(db: Db, v: Viewer, raw: unknown) {
  assertLead(v);
  const x = accountInput.parse(raw);
  return together(db, async (tx) => {
    const house = await lock(tx, v.institutionId),
      company =
        x.companyId === "new" ? await newCompany(tx, house, x.companyName!, x) : await companyFor(tx, v, x.companyId);
    return giveAccounts(tx, v, house, company, [{ x, at: [] }]);
  });
}
/** Adds a company with every bank account it has, at one bank or at several. All of it is saved, or none of it is. */
export async function addCompany(db: Db, v: Viewer, raw: unknown) {
  assertLead(v);
  const x = companyInput.parse(raw);
  return together(db, async (tx) => {
    const house = await lock(tx, v.institutionId);
    return giveAccounts(
      tx,
      v,
      house,
      await newCompany(tx, house, x.companyName, x),
      Object.entries(x.accounts).map(([n, account]) => ({ x: account, at: ["accounts", n] })),
    );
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
