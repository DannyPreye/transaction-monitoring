import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { cache } from "react";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

/** Neon asks for `require`; pg already treats that as `verify-full`, so say so and keep it that way in later versions. */
export const strict = (url: string) => url.replace("sslmode=require", "sslmode=verify-full");

/** The database link Cloudflare gives the app, when it is running there. */
function hyperdrive(): string | undefined {
  try {
    return (getCloudflareContext().env as { HYPERDRIVE?: { connectionString: string } }).HYPERDRIVE?.connectionString;
  } catch {
    return undefined;
  }
}

type Holder = { __waterlineDb?: Promise<Db> };
/** On this computer: the embedded database on disk, or the one in DATABASE_URL. Opened once and shared. */
async function openLocal(): Promise<Db> {
  if (process.env.DATABASE_URL) {
    const pool = new Pool({ connectionString: strict(process.env.DATABASE_URL), max: 5 });
    pool.on("error", (e) => console.error("Database connection dropped", e.message));
    return drizzle(pool, { schema }) as unknown as Db;
  }
  // Never packed into the live app. The names come from the environment first, so the build cannot see what they are.
  const lite = process.env.EMBEDDED_DB ?? "@electric-sql/pglite",
    driver = process.env.EMBEDDED_DB_DRIVER ?? "drizzle-orm/pglite";
  const { PGlite } = (await import(
    /* webpackIgnore: true */ /* turbopackIgnore: true */ lite
  )) as typeof import("@electric-sql/pglite");
  const { drizzle: drizzleLite } = (await import(
    /* webpackIgnore: true */ /* turbopackIgnore: true */ driver
  )) as typeof import("drizzle-orm/pglite");
  return drizzleLite(new PGlite(process.env.PGLITE_DIR ?? ".data/pg"), { schema }) as unknown as Db;
}

/**
 * The database for this request. On Cloudflare every request opens its own connection, because one made
 * for an earlier request cannot be used again; Hyperdrive keeps the real connections warm behind it.
 */
export const getDb = cache(async (): Promise<Db> => {
  const link = hyperdrive();
  if (link) return drizzle(new Pool({ connectionString: link, maxUses: 1 }), { schema }) as unknown as Db;
  const holder = globalThis as unknown as Holder;
  return (holder.__waterlineDb ??= openLocal());
});
