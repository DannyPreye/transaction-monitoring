/**
 * Has AI write the summaries of the demo portfolio, so the first person to open the app does not wait for them.
 * Summaries of figures that have not changed are not written, or paid for, again.
 *
 *   pnpm exec tsx scripts/write-summaries.ts .env.live.local
 */
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import type { Db } from "../src/db";
import * as s from "../src/db/schema";
import { savedInsight, writeInsight } from "../src/server/ai/insight";
import { spent } from "../src/server/ai/openrouter";
import { booksFor } from "../src/server/books";
import { DEMO } from "../src/server/seed";

async function main() {
  const file = process.argv[2];
  if (!file || !existsSync(file)) throw new Error("Name the file with the database address.");
  process.loadEnvFile(file);
  // The key is kept with this computer's own settings.
  if (!process.env.OPENROUTER_API_KEY && existsSync(".env.local")) process.loadEnvFile(".env.local");
  const pool = new Pool({
      connectionString: process.env.DATABASE_URL_UNPOOLED!.replace("sslmode=require", "sslmode=verify-full"),
      max: 3,
    }),
    db = drizzle(pool, { schema: s }) as unknown as Db,
    [person] = await db
      .select({
        userId: s.user.id,
        name: s.user.name,
        email: s.user.email,
        role: s.user.role,
        institutionId: s.institutions.id,
        institution: s.institutions.name,
        practice: s.institutions.practice,
      })
      .from(s.user)
      .innerJoin(s.institutions, eq(s.institutions.id, s.user.institutionId))
      .where(eq(s.user.email, DEMO.lead)),
    who = { ...person, own: false },
    books = await booksFor(db, who);
  for (const id of [null, ...books.map((b) => b.id)]) {
    const name = id ? books.find((b) => b.id === id)!.name : "Every company";
    await writeInsight(db, who, books, id, () => {});
    const x = (await savedInsight(db, who, books, id))!;
    console.log(
      `${name}: ${x.content.checks.claims} statements, ${x.content.checks.removed.length} taken out. ${x.model}`,
    );
  }
  console.log(`AI has cost $${(await spent(db)).total.toFixed(4)} so far.`);
  await pool.end();
}
main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
