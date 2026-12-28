/**
 * Has AI write the insights and the reports of a portfolio, so the first person to open the app does not wait for them.
 * What was written from figures that have not changed is not written, or paid for, again.
 *
 *   pnpm exec tsx --conditions=react-server scripts/write-summaries.ts <file with settings> <email of one of its leads>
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
import { reportOn, writeReport } from "../src/server/reports";
import { viewerIn } from "../src/server/workspaces";

async function main() {
  const [file, email] = process.argv.slice(2);
  if (!file || !existsSync(file) || !email)
    throw new Error("Name the file with the database address, and the email of a lead of the portfolio.");
  process.loadEnvFile(file);
  // The key is kept with this computer's own settings.
  if (!process.env.OPENROUTER_API_KEY && existsSync(".env.local")) process.loadEnvFile(".env.local");
  const pool = new Pool({
      connectionString: process.env.DATABASE_URL_UNPOOLED!.replace("sslmode=require", "sslmode=verify-full"),
      max: 3,
    }),
    db = drizzle(pool, { schema: s }) as unknown as Db,
    [person] = await db.select({ id: s.user.id }).from(s.user).where(eq(s.user.email, email)),
    who = person && (await viewerIn(db, person.id));
  if (!who) throw new Error(`Nobody signs in as ${email}.`);
  const books = await booksFor(db, who);
  for (const id of [null, ...books.map((b) => b.id)]) {
    const name = id ? books.find((b) => b.id === id)!.name : "Every company";
    await writeInsight(db, who, books, id, () => {});
    const x = (await savedInsight(db, who, books, id))!;
    console.log(
      `${name}: ${x.content.checks.claims} statements, ${x.content.checks.removed.length} taken out. ${x.model}`,
    );
    await writeReport(db, who, books, id, () => {});
    const { report } = await reportOn(db, who, books, id),
      { checks } = report.words;
    console.log(
      `  Report: ${checks.claims} statements, ${checks.figures} figures and ${checks.references} references looked up, ${checks.removed.length} taken out.`,
    );
  }
  console.log(`AI has cost $${(await spent(db)).total.toFixed(4)} so far.`);
  await pool.end();
}
main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
