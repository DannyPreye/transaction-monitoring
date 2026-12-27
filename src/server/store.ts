import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import type { Viewer } from "./access";

/** Splits a long list, so no single query gets too big. */
export const chunks = <T>(list: T[], size = 500) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/** Does several changes as one: all of them are saved, or none are. */
export const together = <T>(db: Db, run: (tx: Db) => Promise<T>) => db.transaction((tx) => run(tx as unknown as Db));

/** One change to the books at a time for each institution, so two imports at once cannot trip over each other. */
export async function lock(tx: Db, institutionId: string) {
  const [house] = await tx.select().from(s.institutions).where(eq(s.institutions.id, institutionId)).for("update");
  return house;
}

/** Writes down who did what. */
export const record = (tx: Db, v: Viewer, action: string, summary: string, companyId?: string) =>
  tx
    .insert(s.activity)
    .values({ institutionId: v.institutionId, actorId: v.userId, action, summary: summary.slice(0, 1000), companyId });
