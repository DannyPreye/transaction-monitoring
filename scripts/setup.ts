/**
 * Creates the tables, then the demo portfolios and logins. Safe to run again: it never touches what people recorded. The
 * wording of alerts is kept up to date, because rules write it.
 */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { hashPassword } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { migrate as migrateLite } from "drizzle-orm/pglite/migrator";
import { Pool } from "pg";
import type { Db } from "../src/db";
import * as schema from "../src/db/schema";
import { refreshAlerts } from "../src/server/alerts";
import { DEMO, seed } from "../src/server/seed";
import { together } from "../src/server/store";

const MAILBOX = "dataset/transaction_alerts.mbox";

async function open(): Promise<{ db: Db; close: () => Promise<void> }> {
  // Changing tables needs a direct connection, not a pooled one.
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (url) {
    const pool = new Pool({ connectionString: url.replace("sslmode=require", "sslmode=verify-full"), max: 1 }),
      db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: "drizzle" });
    console.log(`Tables ready on ${new URL(url).hostname.split(".").slice(-3).join(".")}.`);
    return { db: db as unknown as Db, close: () => pool.end() };
  }
  const { PGlite } = await import("@electric-sql/pglite"),
    { drizzle: drizzleLite } = await import("drizzle-orm/pglite"),
    dir = process.env.PGLITE_DIR ?? ".data/pg";
  mkdirSync(dir, { recursive: true });
  const lite = new PGlite(dir),
    db = drizzleLite(lite, { schema });
  await migrateLite(db, { migrationsFolder: "drizzle" });
  console.log("Tables ready in the embedded database.");
  return { db: db as unknown as Db, close: () => lite.close() };
}

async function main() {
  const file = process.argv[2] ?? ".env.local";
  if (existsSync(file)) process.loadEnvFile(file);
  const password = process.env.DEMO_PASSWORD;
  if (!password || password.length < 12) throw new Error(`Set DEMO_PASSWORD (12 characters or more) in ${file} first.`);
  const { db, close } = await open();
  try {
    const mail = existsSync(MAILBOX)
        ? { name: "transaction_alerts.mbox", bytes: new Uint8Array(readFileSync(MAILBOX)) }
        : undefined,
      made = await seed(db, await hashPassword(password), mail);
    if (!made) {
      const companies = await db.select({ id: schema.companies.id }).from(schema.companies);
      await together(db, async (tx) => {
        // It had another name at first.
        await tx
          .update(schema.institutions)
          .set({ name: "Practice portfolio" })
          .where(eq(schema.institutions.name, "Practice workspace"));
        await refreshAlerts(
          tx,
          companies.map((c) => c.id),
        );
      });
      console.log(`Already set up. The alerts of ${companies.length} companies were worked out again.`);
    } else
      console.log(
        `Logins ready: ${Object.values(DEMO).join(", ")}.${mail ? " The 200 emails are imported for the first one." : ` No ${MAILBOX} here, so every portfolio starts empty.`}`,
      );
  } finally {
    await close();
  }
}
main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
