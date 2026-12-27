import { existsSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { banksFrom } from "@/lib/banks";
import { limitsSchema } from "@/lib/limits";
import type { Viewer } from "@/server/access";
import { booksFor } from "@/server/books";
import { savePerson } from "@/server/people";
import { viewerIn } from "@/server/workspaces";

/** Ark Capital's own files are not in the repository. Put them in dataset/ to run the tests that use them. */
export const MBOX = "dataset/transaction_alerts.mbox",
  CSV = "dataset/transaction_alerts_raw.csv",
  hasDataset = existsSync(MBOX) && existsSync(CSV);
export const file = (path: string) => new Uint8Array(readFileSync(path));
export const bytes = (text: string) => new TextEncoder().encode(text);

/** The list of accounts that came with the 200 emails, as test data. Balances and limits are in naira. */
const REGISTRY = [
  { name: "Alpha Commodities", bank: "Bank A", last4: "1234", opening: 8_000_000, floor: 2_000_000, large: 5_000_000 },
  { name: "Horizon Trading", bank: "Bank B", last4: "5678", opening: 15_000_000, floor: 5_000_000, large: 10_000_000 },
];
export const OPENED_ON = "2026-12-21",
  BANK_ROWS = [
    { domain: "bank-a.example", bank: "Bank A" },
    { domain: "bank-b.example", bank: "Bank B" },
  ],
  /** The two banks, for reading an email without a database. */ BANKS = banksFrom(BANK_ROWS);
/** The two companies with their accounts, limits and banks. */
export async function openBooks(db: Db, institutionId: string) {
  await db.insert(s.banks).values(BANK_ROWS.map((b) => ({ ...b, institutionId })));
  const ids: Record<string, string> = {};
  for (const r of REGISTRY) {
    const [c] = await db
      .insert(s.companies)
      .values({
        institutionId,
        name: r.name,
        limits: limitsSchema.parse({ floor: r.floor * 100, large: r.large * 100 }),
      })
      .returning({ id: s.companies.id });
    await db.insert(s.accounts).values({
      institutionId,
      companyId: c.id,
      bank: r.bank,
      last4: r.last4,
      opening: r.opening * 100,
      openedOn: OPENED_ON,
    });
    ids[r.name] = c.id;
  }
  return ids;
}
async function people(db: Db) {
  const house = async (name: string, domain: string) =>
      (await db.insert(s.institutions).values({ name, domain }).returning())[0].id,
    main = await house("BAS Finance", "bas-finance.example"),
    elsewhere = await house("Another organisation", "elsewhere.example"),
    ids = await openBooks(db, main),
    add = async (at: string, email: string, name: string, role: Viewer["role"], companies?: string[]) =>
      (await viewerIn(db, await savePerson(db, at, { name, email, role, companies }, "not-a-real-hash")))!;
  await openBooks(db, elsewhere);
  return {
    lead: await add(main, "lead@bas-finance.example", "Monitoring lead", "lead"),
    analyst: await add(main, "alpha@bas-finance.example", "Alpha analyst", "analyst", [ids["Alpha Commodities"]]),
    other: await add(elsewhere, "lead@elsewhere.example", "Lead elsewhere", "lead"),
  };
}

let migrated: Promise<File | Blob> | undefined;
/** A real Postgres in memory with no portfolio in it at all. */
export async function nothing() {
  await world();
  return drizzle(new PGlite({ loadDataDir: await migrated! }), { schema: s }) as unknown as Db;
}
/** A real Postgres in memory, with the two companies from the brief and no emails. */
export async function world() {
  migrated ??= (async () => {
    const lite = new PGlite();
    await migrate(drizzle(lite, { schema: s }), { migrationsFolder: "drizzle" });
    return lite.dumpDataDir("none");
  })();
  const db = drizzle(new PGlite({ loadDataDir: await migrated }), { schema: s }) as unknown as Db;
  return { db, ...(await people(db)) };
}

/** Everything that must not change when the same emails are imported again. */
export async function snapshot(db: Db, v: Viewer) {
  const books = await booksFor(db, v),
    alerts = await db
      .select({
        key: s.alerts.key,
        why: s.alerts.why,
        status: s.alerts.status,
        off: s.alerts.withdrawnAt,
        company: s.companies.name,
      })
      .from(s.alerts)
      .innerJoin(s.companies, eq(s.companies.id, s.alerts.companyId))
      .where(eq(s.companies.institutionId, v.institutionId))
      .orderBy(asc(s.companies.name), asc(s.alerts.key)),
    held = await db
      .select({ reason: s.emails.reason, why: s.emails.why, print: s.emails.fingerprint })
      .from(s.emails)
      .where(eq(s.emails.result, "held"))
      .orderBy(asc(s.emails.fingerprint));
  const plain = (key: string) => key.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "account");
  return {
    companies: books.map((b) => ({
      name: b.name,
      entries: b.entries.map((e) => [e.reference, e.kind, e.amount, e.at.toISOString(), e.about, e.reported, e.total]),
      refused: b.refused.map((f) => [f.reference, f.amount]),
    })),
    alerts: alerts.filter((a) => !a.off).map((a) => ({ ...a, key: plain(a.key) })),
    held,
  };
}

const at = (iso: string) => new Date(iso);
type Mail = { id?: string; from?: string; subject?: string; sent?: string; body: string; html?: boolean };
/** Builds a mailbox file out of a few emails. */
export const mailbox = (...mails: Mail[]) =>
  bytes(
    mails
      .map((m, i) =>
        [
          `From MAILER-DAEMON ${at(m.sent ?? "2026-12-31T20:00:00Z")
            .toUTCString()
            .replace(/^(\w{3}), (\d\d) (\w{3}) (\d{4}) ([\d:]+) GMT$/, "$1 $3 $2 $5 $4")}`,
          `Message-ID: <${m.id ?? `extra-${i}-${m.body.length}@synthetic.example`}>`,
          `From: ${m.from ?? "Bank A Alerts <alerts@bank-a.example>"}`,
          "To: portfolio-alerts@bas-finance.example",
          `Subject: ${m.subject ?? "Transaction alert"}`,
          `Date: ${at(m.sent ?? "2026-12-31T20:00:00Z").toUTCString()}`,
          `Content-Type: text/${m.html ? "html" : "plain"}; charset="utf-8"`,
          "Content-Transfer-Encoding: 8bit",
          "",
          m.body,
          "",
        ].join("\n"),
      )
      .join("\n"),
  );
export const BANK_B = "Bank B Alerts <notifications@bank-b.example>";
/** A Bank A alert. */
export const alertA = (o: {
  ref: string;
  amount: string;
  at: string;
  kind?: "DEBIT" | "CREDIT";
  acct?: string;
  about?: string;
  balance?: string;
  status?: string;
}) =>
  [
    "Dear Customer,",
    "",
    `Account: ******${o.acct ?? "1234"}`,
    `Transaction Type: ${o.kind ?? "DEBIT"}`,
    `Amount: ${o.amount}`,
    `Transaction Date: ${o.at} WAT`,
    `Narration: ${o.about ?? "Transfer to XYZ Suppliers"}`,
    `Reference: ${o.ref}`,
    ...(o.balance ? [`Available Balance: ${o.balance}`] : []),
    ...(o.status ? [`Status: ${o.status}`] : []),
  ].join("\n");
/** A Bank B alert. */
export const alertB = (o: {
  ref: string;
  amount: string;
  at: string;
  into?: boolean;
  acct?: string;
  about?: string;
  balance?: string;
}) =>
  [
    "Transaction notification",
    "",
    `A/c No: XXXX${o.acct ?? "5678"}`,
    `${o.into ? "Deposit received" : "Withdrawal posted"}: ${o.amount}`,
    `Value Date: ${o.at} WAT`,
    `Description: ${o.about ?? "Vendor settlement"}`,
    `Txn ID: ${o.ref}`,
    ...(o.balance ? [`Bal: ${o.balance}`] : []),
  ].join("\n");
