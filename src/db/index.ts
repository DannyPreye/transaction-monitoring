import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { cloudflare } from "@/lib/cloudflare";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

/** Neon asks for `require`; pg already treats that as `verify-full`, so say so and keep it that way in later versions. */
export const strict = (url: string) => url.replace("sslmode=require", "sslmode=verify-full");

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

/** On Cloudflare: the database of each request that is being answered. */
const perRequest = new WeakMap<object, Db>();
/**
 * The database. On Cloudflare a connection cannot outlive its request, so each request opens a few of its own and uses
 * them for all its questions; they close with it. Hyperdrive keeps the real connections warm behind them.
 */
export async function getDb(): Promise<Db> {
  const here = cloudflare(),
    link = here?.env.HYPERDRIVE?.connectionString;
  if (!here || !link) return ((globalThis as unknown as Holder).__waterlineDb ??= openLocal());
  let db = perRequest.get(here.ctx);
  if (!db) {
    // Cloudflare allows six open connections for a request, and AI needs one of them.
    const pool = new Pool({ connectionString: link, max: 4, idleTimeoutMillis: 0 });
    pool.on("error", (e) => console.error("Database connection dropped:", e.message));
    perRequest.set(here.ctx, (db = drizzle(pool, { schema }) as unknown as Db));
  }
  return db;
}
