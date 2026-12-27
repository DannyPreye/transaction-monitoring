import { sql } from "drizzle-orm";
import { getDb } from "@/db";

/** For uptime checks: says whether the app and its database answer. It gives nothing else away. */
export async function GET() {
  try {
    await (await getDb()).execute(sql`select 1`);
    return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("Health check failed", e);
    return Response.json({ ok: false }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
