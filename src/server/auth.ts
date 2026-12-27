import "server-only";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "@/db";
import * as schema from "@/db/schema";
import { insidePath } from "@/lib/paths";
import type { Viewer } from "./access";
import { siteUrl } from "./site";

/** Made for each request, because on Cloudflare so is the database connection it uses. */
export const auth = cache(async () => {
  const db = await getDb();
  return betterAuth({
    database: drizzleAdapter(db, { provider: "pg", schema }),
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL: siteUrl(),
    // Accounts are made by the institution. Nobody can sign themselves up.
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 12, maxPasswordLength: 128 },
    user: {
      additionalFields: {
        role: { type: "string", required: true, input: false },
        institutionId: { type: "string", required: true, input: false },
        disabledAt: { type: "date", required: false, input: false },
      },
    },
    // A working day, extended while in use. Sign-in attempts are limited in signin.ts.
    session: { expiresIn: 12 * 60 * 60, updateAge: 60 * 60 },
    databaseHooks: {
      session: {
        create: {
          before: async (session) => {
            const [u] = await db
              .select({ off: schema.user.disabledAt })
              .from(schema.user)
              .where(eq(schema.user.id, session.userId));
            if (!u || u.off) throw new APIError("UNAUTHORIZED");
          },
        },
      },
    },
    plugins: [nextCookies()],
    telemetry: { enabled: false },
  });
});

/** Who is signed in, read fresh from the database once for each request. */
export const currentViewer = cache(async (): Promise<Viewer | null> => {
  const found = await (await auth()).api.getSession({ headers: await headers() });
  if (!found) return null;
  const db = await getDb(),
    [row] = await db
      .select({
        userId: schema.user.id,
        name: schema.user.name,
        email: schema.user.email,
        role: schema.user.role,
        off: schema.user.disabledAt,
        institutionId: schema.institutions.id,
        institution: schema.institutions.name,
        practice: schema.institutions.practice,
      })
      .from(schema.user)
      .innerJoin(schema.institutions, eq(schema.institutions.id, schema.user.institutionId))
      .where(eq(schema.user.id, found.user.id));
  if (!row || row.off) return null;
  const { off, ...viewer } = row;
  void off;
  return viewer;
});

/** For every page and every change. `to` is where to come back to after signing in. */
export async function requireViewer(to = "/"): Promise<Viewer> {
  const v = await currentViewer();
  if (v) return v;
  const back = insidePath(to);
  redirect(back === "/" ? "/login" : `/login?to=${encodeURIComponent(back)}`);
}
export async function requireLead(to = "/"): Promise<Viewer> {
  const v = await requireViewer(to);
  if (v.role !== "lead") redirect("/");
  return v;
}
