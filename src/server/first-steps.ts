import "server-only";
import { and, count, eq } from "drizzle-orm";
import { getDb } from "@/db";
import * as s from "@/db/schema";
import type { Viewer } from "./access";
import type { CompanyBooks } from "./books";
import type { AlertRow } from "./view";

export type Stage = { title: string; text: string; href: string; go: string; done: boolean };

/** The way through a new portfolio. Each step is ticked by what is in the records, not by a click. */
export async function stages(v: Viewer, books: CompanyBooks[], alerts: AlertRow[], held: number): Promise<Stage[]> {
  const db = await getDb(),
    [[written], [planned]] = await Promise.all([
      db.select({ n: count() }).from(s.insights).where(eq(s.insights.institutionId, v.institutionId)),
      db
        .select({ n: count() })
        .from(s.notes)
        .innerJoin(s.companies, eq(s.companies.id, s.notes.companyId))
        .where(and(eq(s.companies.institutionId, v.institutionId), eq(s.notes.kind, "action"))),
    ]),
    began = books.some((b) => b.entries.length);
  return [
    {
      title: "Add a company",
      text: "Its name, its bank accounts and its risk thresholds. You can also skip this and load the bank’s emails first. The app then lists the accounts it finds in them.",
      href: "/companies/new",
      go: "Add a company",
      done: books.length > 0,
    },
    {
      title: "Load its transactions",
      text: "The emails its bank sent about them, or a bank statement saved as a .csv table. Or connect the mailbox that gets the bank’s emails, and they come in by themselves.",
      href: books.length === 1 ? `/companies/${books[0].id}` : "/import",
      go: "Load transactions",
      done: began,
    },
    {
      title: "Review what the app was not sure about",
      text: "Anything with a part missing, or from an unknown account, waits for you and is not counted.",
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
  ];
}
