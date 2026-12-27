import "server-only";
import { and, count, eq } from "drizzle-orm";
import { getDb } from "@/db";
import * as s from "@/db/schema";
import type { Viewer } from "./access";
import { importsFor } from "./records";
import type { AlertRow } from "./view";

export type Stage = { title: string; text: string; href: string; go: string; done: boolean };

/** The way through the app from an empty portfolio. Each step is ticked by what is in the records, not by a click. */
export async function stages(v: Viewer, alerts: AlertRow[], held: number): Promise<Stage[]> {
  const db = await getDb(),
    [past, [written], [planned]] = await Promise.all([
      importsFor(v),
      db.select({ n: count() }).from(s.insights).where(eq(s.insights.institutionId, v.institutionId)),
      db
        .select({ n: count() })
        .from(s.notes)
        .innerJoin(s.companies, eq(s.companies.id, s.notes.companyId))
        .where(and(eq(s.companies.institutionId, v.institutionId), eq(s.notes.kind, "action"))),
    ]),
    began = past.length > 0;
  return [
    {
      title: "Import transaction notifications",
      text: "The supplied ZIP, or the mailbox or table inside it. Each one gives the same result.",
      href: "/import",
      go: "Import notifications",
      done: began,
    },
    {
      title: "Review what the app was not sure about",
      text: "Notifications with something missing, or from an unknown account, wait for you and are not counted.",
      href: "/held",
      go: "Review them",
      done: began && !held,
    },
    {
      title: "Investigate a risk alert",
      text: "See what triggered it and the transactions behind it. Record what you find, and resolve it.",
      href: "/alerts",
      go: "See the risk alerts",
      done: alerts.some((a) => a.status !== "open"),
    },
    {
      title: "Review the AI insights",
      text: "A summary, unusual activity, risks, trends and recommendations, with the transactions behind them.",
      href: "/insights",
      go: "Open the AI insights",
      done: written.n > 0,
    },
    {
      title: "Record an action",
      text: "On an alert, on a company, or straight from a recommendation.",
      href: alerts[0] ? `/companies/${alerts[0].companyId}#notes` : "/companies",
      go: "Record an action",
      done: planned.n > 0,
    },
    {
      title: "Import more, and see the figures change",
      text: "The import page has test emails that are late, repeated, contradicting and unknown.",
      href: "/import",
      go: "Import more",
      done: past.length > 1,
    },
  ];
}
