import "server-only";
import { count, eq } from "drizzle-orm";
import { getDb } from "@/db";
import * as s from "@/db/schema";
import type { Viewer } from "./access";
import { importsFor } from "./records";
import type { AlertRow } from "./view";

export type Stage = { title: string; text: string; href: string; go: string; done: boolean };

/** The way through the app from an empty workspace. Each step is ticked by what is in the records, not by a click. */
export async function stages(v: Viewer, alerts: AlertRow[], held: number): Promise<Stage[]> {
  const db = await getDb(),
    past = await importsFor(v),
    [written] = await db.select({ n: count() }).from(s.insights).where(eq(s.insights.institutionId, v.institutionId)),
    waited = past.some((i) => i.counts.held);
  return [
    {
      title: "Import the bank emails",
      text: "The mailbox file or the table of raw emails. Either one gives the same result.",
      href: "/import",
      go: "Import emails",
      done: past.length > 0,
    },
    {
      title: "Decide on the doubtful ones",
      text: "Emails with something missing, or from an account nobody knows, wait and are not counted.",
      href: "/held",
      go: "See what is waiting",
      done: waited && !held,
    },
    {
      title: "Follow an alert to its emails",
      text: "See why it was raised, write down what you found and resolve it.",
      href: "/alerts",
      go: "See the alerts",
      done: alerts.some((a) => a.status !== "open"),
    },
    {
      title: "Have AI explain it",
      text: "A summary with the transactions behind every statement.",
      href: "/#summary",
      go: "Go to the summary",
      done: written.n > 0,
    },
    {
      title: "Import more, and watch the figures move",
      text: "The test file on the import page has late, repeated, contradicting and unknown emails.",
      href: "/import",
      go: "Import more",
      done: past.length > 1,
    },
  ];
}
