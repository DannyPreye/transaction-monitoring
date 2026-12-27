/**
 * Creates or updates the tables. On an empty database it then sets up the organisation, the people who sign in, and
 * the files to start with. All of that comes from files. None of it is in the code.
 *
 *   pnpm run setup [file with settings] [organisation file] [files or folders to load]
 *
 * The defaults are .env.local, setup/organisation.json and dataset/. Everyone starts with the password in
 * SETUP_PASSWORD. Safe to run again: it never touches what people recorded. The wording of alerts is kept up to date,
 * because rules write it.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { hashPassword } from "better-auth/crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { migrate as migrateLite } from "drizzle-orm/pglite/migrator";
import { Pool } from "pg";
import type { Db } from "../src/db";
import * as schema from "../src/db/schema";
import { refreshAlerts } from "../src/server/alerts";
import { install } from "../src/server/install";
import { together } from "../src/server/store";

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

/** The files to start with: a folder of them, or one file. */
function filesAt(path: string) {
  if (!existsSync(path)) return [];
  const paths = statSync(path).isDirectory() ? readdirSync(path).map((f) => join(path, f)) : [path];
  return paths
    .filter((p) => /\.(?:zip|mbox|eml|csv|txt)$/i.test(p))
    .map((p) => ({ name: basename(p), bytes: new Uint8Array(readFileSync(p)) }));
}

async function main() {
  const [settings = ".env.local", organisation = "setup/organisation.json", ...chosen] = process.argv.slice(2),
    start = chosen.length ? chosen : ["dataset"];
  if (existsSync(settings)) process.loadEnvFile(settings);
  const password = process.env.SETUP_PASSWORD ?? process.env.DEMO_PASSWORD;
  if (!password || password.length < 12)
    throw new Error(`Set SETUP_PASSWORD (12 characters or more) in ${settings} first.`);
  const none = chosen.find((p) => !existsSync(p));
  if (none) throw new Error(`There is nothing at ${none}.`);
  const { db, close } = await open();
  try {
    const files = start.flatMap(filesAt),
      made = await install(db, JSON.parse(readFileSync(organisation, "utf8")), await hashPassword(password), files);
    if (made) {
      console.log(`${made.name} is set up. Can sign in: ${made.people.join(", ")}.`);
      console.log(
        files.length
          ? `From ${files.map((f) => f.name).join(", ")}: ${made.companies} companies and ${made.transactions} transactions.`
          : "There are no files to load, so it starts empty.",
      );
      return;
    }
    const companies = await db.select({ id: schema.companies.id }).from(schema.companies);
    await together(db, (tx) =>
      refreshAlerts(
        tx,
        companies.map((c) => c.id),
      ),
    );
    console.log(`Already set up. The alerts of ${companies.length} companies were worked out again.`);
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
