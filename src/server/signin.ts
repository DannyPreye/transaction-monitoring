import { createHash } from "node:crypto";
import { and, count, eq, gt, lt, or } from "drizzle-orm";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { Refused } from "./access";

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const MINUTES = 15,
  PER_PAIR = 5,
  PER_ADDRESS = 40,
  PER_ACCOUNT = 60;

/** Which attempts are about one email address, as patterns to look for. */
export const attemptsOf = (email: string) => [`pair:${hash(email)}:%`, `to:${hash(email)}`];

/** Counts an attempt before the password is checked, so guesses sent at the same time cannot slip through. */
export async function startAttempt(db: Db, email: string, address: string) {
  const since = new Date(Date.now() - MINUTES * 60_000),
    pair = `pair:${hash(email)}:${hash(address)}`,
    limits: [string, number][] = [
      [pair, PER_PAIR],
      [`from:${hash(address)}`, PER_ADDRESS],
      [`to:${hash(email)}`, PER_ACCOUNT],
    ];
  await db.delete(s.attempts).where(lt(s.attempts.at, new Date(Date.now() - 24 * 60 * 60_000)));
  const mine = await db
    .insert(s.attempts)
    .values(limits.map(([key]) => ({ key })))
    .returning({ id: s.attempts.id });
  for (const [key, most] of limits) {
    const [{ n }] = await db
      .select({ n: count() })
      .from(s.attempts)
      .where(and(eq(s.attempts.key, key), gt(s.attempts.at, since)));
    if (n > most) throw new Refused(`Too many attempts. Wait ${MINUTES} minutes, then try again.`);
  }
  return {
    succeeded: () =>
      db.delete(s.attempts).where(or(eq(s.attempts.key, pair), ...mine.map((m) => eq(s.attempts.id, m.id)))),
  };
}

/** Counts every use of something that costs money or work, successful or not. */
export async function limitUse(db: Db, what: string, who: string, most: number, minutes = MINUTES) {
  const key = `${what}:${hash(who)}`;
  await db.insert(s.attempts).values({ key });
  const [{ n }] = await db
    .select({ n: count() })
    .from(s.attempts)
    .where(and(eq(s.attempts.key, key), gt(s.attempts.at, new Date(Date.now() - minutes * 60_000))));
  if (n > most) throw new Refused(`That is a lot in a short time. Wait ${minutes} minutes, then try again.`);
}
