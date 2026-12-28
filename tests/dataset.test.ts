import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/db/schema";
import { bankCheck, totals } from "@/lib/ledger";
import { passThrough } from "@/lib/rules";
import { moment } from "@/lib/time";
import type { Viewer } from "@/server/access";
import { booksFor, type CompanyBooks } from "@/server/books";
import { importFile } from "@/server/importing";
import type { Db } from "@/db";
import { CSV, file, hasDataset, MBOX, snapshot, world } from "./world";

const N = 100; // kobo in a naira
/** The answers were worked out separately, with other code, from each of the two files. */
describe.skipIf(!hasDataset)("the 200 emails from the brief", () => {
  let db: Db, lead: Viewer, alpha: CompanyBooks, horizon: CompanyBooks, first: Awaited<ReturnType<typeof importFile>>;
  beforeAll(async () => {
    ({ db, lead } = await world());
    first = await importFile(db, lead, "transaction_alerts.mbox", file(MBOX));
    [alpha, horizon] = await booksFor(db, lead);
  });

  it("accounts for every email", () => {
    expect(first.counts).toEqual({ posted: 182, copy: 6, repeat: 5, held: 4, failed: 1, notice: 2, unreadable: 0 });
    expect(first.total).toBe(200);
  });

  it("gets both companies' figures right, to the kobo", () => {
    expect(totals(alpha.entries)).toEqual({
      moneyIn: 74_300_000 * N,
      moneyOut: 79_645_000 * N,
      net: -5_345_000 * N,
      countIn: 39,
      countOut: 52,
      count: 91,
    });
    expect(alpha.entries.at(-1)!.total).toBe(2_655_000 * N);
    const t = totals(horizon.entries);
    expect([t.moneyIn, t.moneyOut, t.net, t.count]).toEqual([164_300_000 * N, 164_420_000 * N, -120_000 * N, 91]);
    expect(horizon.entries.at(-1)!.total).toBe(14_880_000 * N);
  });

  it("finds the lowest point of each", () => {
    const low = (b: CompanyBooks) => b.entries.reduce((a, e) => (e.total < a.total ? e : a));
    expect([low(alpha).reference, low(alpha).total, moment(low(alpha).at)]).toEqual([
      "TXN026",
      395_000 * N,
      "26 Dec 2026, 15:05",
    ]);
    expect([low(horizon).reference, low(horizon).total]).toEqual(["HB021", 9_280_000 * N]);
  });

  it("agrees with every balance the banks printed", () => {
    expect(bankCheck(alpha.entries)).toMatchObject({ given: 48, agree: 48 });
    expect(bankCheck(horizon.entries)).toMatchObject({ given: 89, agree: 89 });
  });

  it("holds the four doubtful emails, each for the right reason", async () => {
    const held = await db.select().from(s.emails).where(eq(s.emails.result, "held"));
    expect(Object.fromEntries(held.map((h) => [h.parts.reference, h.reason]))).toEqual({
      TXNINCOMPLETE: "amount",
      HBINCOMPLETE: "amount",
      TXNUNKNOWN: "account",
      HBUNMAPPED: "account",
    });
  });

  it("raises the alerts in the answer key, and no others", async () => {
    const rows = await db
        .select({
          rule: s.alerts.rule,
          key: s.alerts.key,
          company: s.companies.name,
          title: s.alerts.title,
          why: s.alerts.why,
          ongoing: s.alerts.ongoing,
        })
        .from(s.alerts)
        .innerJoin(s.companies, eq(s.companies.id, s.alerts.companyId)),
      of = (company: string) =>
        Object.fromEntries(
          [
            ...Map.groupBy(
              rows.filter((r) => r.company.startsWith(company)),
              (r) => r.rule,
            ),
          ].map(([k, v]) => [k, v.length]),
        );
    expect(of("Alpha")).toEqual({
      "low-balance": 22,
      "large-payment": 4,
      "failed-payment": 1,
      "pass-through": 1,
      "activity-jump": 1,
      "outflow-jump": 1,
      drain: 1,
      "one-payee": 2,
      "unlike-before": 1,
    });
    expect(of("Horizon")).toEqual({
      "large-payment": 4,
      "pass-through": 1,
      "activity-jump": 1,
      "outflow-jump": 1,
      "one-payee": 1,
      "unlike-before": 1,
    });
    const large = rows
      .filter((r) => r.rule === "large-payment")
      .map((r) => r.key.split(":")[2])
      .sort();
    expect(large).toEqual(["HB009", "HB021", "HB045", "HB071", "TXN002", "TXN010", "TXN045", "TXN071"]);
    expect([passThrough(alpha).length, passThrough(horizon).length]).toEqual([26, 28]);
    expect(rows.filter((r) => r.rule === "low-balance" && r.ongoing)).toEqual([]);
    expect(
      rows
        .filter((r) => /jump|drain/.test(r.rule))
        .map((r) => `${r.company.split(" ")[0]} ${r.key}`)
        .sort(),
    ).toEqual([
      "Alpha activity-jump:2026-12-27",
      "Alpha drain:2026-12-24",
      "Alpha outflow-jump:2026-12-28",
      "Horizon activity-jump:2026-12-27",
      "Horizon outflow-jump:2026-12-26",
    ]);
    expect(
      rows
        .filter((r) => r.rule === "one-payee")
        .map((r) => r.title)
        .sort(),
    ).toEqual([
      "20.9% of outflows went on “Warehouse charges”",
      "22.1% of outflows went on “Depot services”",
      "22.3% of outflows went to XYZ Suppliers",
    ]);
    // Worked out by hand from the emails.
    const says = (rule: string, company: string) =>
      rows.find((r) => r.rule === rule && r.company.startsWith(company))!.why;
    expect(says("pass-through", "Alpha")).toBe(
      "26 payments in, worth ₦51,400,000 in all, were each followed within 30 minutes by a payment out of at least 90% of the amount, worth ₦49,340,000 in all. This went on from 27 Dec, 08:00 to 31 Dec, 13:30, and was 95% of all the money that came in over that time.",
    );
    expect(says("pass-through", "Horizon")).toContain("28 payments in, worth ₦125,700,000 in all");
    expect(says("pass-through", "Horizon")).toContain("worth ₦123,550,000 in all");
    expect(says("unlike-before", "Alpha")).toBe(
      "The 3 earlier payments from Northern Grain Merchants averaged ₦1,283,333.33, and none was over ₦2,100,000. TXN044 is 3.3 times that.",
    );
    expect(says("unlike-before", "Horizon")).toBe(
      "The 3 earlier payments to Logistics Services Ltd averaged ₦1,006,666.67, and none was over ₦1,220,000. HB041 is 4.1 times that.",
    );
  });

  it("changes nothing when the same emails come again, from either file", async () => {
    const before = await snapshot(db, lead);
    expect((await importFile(db, lead, "again.mbox", file(MBOX))).counts).toMatchObject({ repeat: 200, posted: 0 });
    expect((await importFile(db, lead, "same.csv", file(CSV))).counts).toMatchObject({ repeat: 200, posted: 0 });
    expect(await snapshot(db, lead)).toEqual(before);
  });

  it("gives the same result from the .csv alone", async () => {
    const other = await world();
    const r = await importFile(other.db, other.lead, "transaction_alerts_raw.csv", file(CSV));
    expect(r.counts).toEqual(first.counts);
    expect(await snapshot(other.db, other.lead)).toEqual(await snapshot(db, lead));
  });

  it("always uses the bank's own email as the source, even when a forwarded copy came first", async () => {
    const rows = await db
      .select({ forwarded: s.emails.forwardedBy })
      .from(s.transactions)
      .innerJoin(s.emails, eq(s.emails.id, s.transactions.emailId));
    expect(rows.filter((r) => r.forwarded)).toEqual([]);
  });
});
