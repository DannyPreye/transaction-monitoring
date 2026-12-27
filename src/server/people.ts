import { randomUUID } from "node:crypto";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import type { Viewer } from "./access";

export type NewPerson = {
  name: string;
  email: string;
  role: Viewer["role"];
  /** The companies an analyst may see. A lead sees every one. */ companies?: string[];
  /** They must choose their own password at their first sign-in. */ mustChange?: boolean;
};
/** Saves someone who may sign in, with the hash of their password. */
export async function savePerson(tx: Db, institutionId: string, p: NewPerson, passwordHash: string) {
  const id = randomUUID();
  await tx.insert(s.user).values({
    id,
    name: p.name,
    email: p.email,
    role: p.role,
    institutionId,
    emailVerified: true,
    mustChange: p.mustChange ?? false,
  });
  await tx
    .insert(s.account)
    .values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: passwordHash });
  if (p.role === "analyst" && p.companies?.length)
    await tx.insert(s.userCompanies).values(p.companies.map((companyId) => ({ userId: id, companyId })));
  return id;
}
