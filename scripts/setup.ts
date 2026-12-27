/** Creates the tables, then the demo workspaces and logins. Safe to run again: it never touches data that is there. */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { hashPassword } from "better-auth/crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { migrate as migrateLite } from "drizzle-orm/pglite/migrator";
import { Pool } from "pg";
import type { Db } from "../src/db";
import * as schema from "../src/db/schema";
import { DEMO, seed } from "../src/server/seed";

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
    if (!made) console.log("Already set up. Nothing changed.");
    else
      console.log(
        `Logins ready: ${Object.values(DEMO).join(", ")}.${mail ? " The 200 emails are imported for the first one." : ` No ${MAILBOX} here, so every workspace starts empty.`}`,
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
