import Link from "@/components/link";
import { InsightCard } from "@/components/insight-card";
import { STATUS } from "@/components/alert-status";
import { Page } from "@/components/page";
import { BackLink, Fit, Level, LinkTabs, Nothing, PageHead, Panel, Stat } from "@/components/parts";
import { PrintButton } from "@/components/print-button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Key, Waterline } from "@/components/waterline";
import { WriteInsight } from "@/components/write-insight";
import { bankName } from "@/lib/banks";
import type { Query } from "@/lib/filters";
import { groupAlerts } from "@/lib/groups";
import { bankCheck, totals } from "@/lib/ledger";
import { count, naira, nairaChange, percent } from "@/lib/money";
import { shares } from "@/lib/shares";
import { dayShort, dayText, moment, momentShort } from "@/lib/time";
import { cashNow, latest, standing } from "@/lib/words";
import { shownInsight } from "@/server/ai/shown";
import { requireViewer } from "@/server/auth";
import type { CompanyBooks } from "@/server/books";
import { notesFor } from "@/server/records";
import { chartOf, myAlerts, myBooks, type AlertRow } from "@/server/view";

export const metadata = { title: "Report" };
type Notes = Awaited<ReturnType<typeof notesFor>>;

/** One company on paper: figures, chart, alerts with what was found, days, payees and notes. */
function Company({
  b,
  alerts,
  notes,
  several,
}: {
  b: CompanyBooks;
  alerts: AlertRow[];
  notes: Notes;
  several: boolean;
}) {
  const t = totals(b.entries),
    chart = chartOf(b),
    low = Math.min(b.opening, ...b.entries.map((e) => e.total)),
    checks = b.accounts.map((a) => bankCheck(b.entries.filter((e) => e.accountId === a.id))),
    given = checks.reduce((a, c) => a + c.given, 0),
    agree = checks.reduce((a, c) => a + c.agree, 0),
    written = notes.filter((n) => n.kind === "note" || n.kind === "action");
  return (
    <>
      <Panel
        title={several ? b.name : "Where it stands"}
        note={`${standing(b)} ${given ? `${agree} of ${given} balances printed by the bank match our estimate.` : "The bank has printed no balance yet."}`}
      >
        <div className="mb-7 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 lg:grid-cols-5">
          <Stat label="Cash, our estimate" value={naira(cashNow(b))} />
          <Stat label="Money in" value={naira(t.moneyIn)} note={count(t.countIn, "payment")} />
          <Stat label="Money out" value={naira(t.moneyOut)} note={count(t.countOut, "payment")} />
          <Stat label="Net" value={nairaChange(t.net)} />
          <Stat
            label="Lowest cash"
            value={naira(low)}
            note={`Minimum ${b.limits.floor ? naira(b.limits.floor) : "not set"}`}
          />
        </div>
        <Waterline {...chart} height={200} />
        <div className="mt-3 pl-[60px]">
          <Key floor={b.limits.floor > 0} flags={chart.flags} />
        </div>
      </Panel>
      <Panel title={several ? `Alerts at ${b.name}` : "Alerts"} flush>
        {alerts.length ? (
          <ul className="rows">
            {groupAlerts(alerts).map((g) => {
              const open = g.alerts.filter((a) => a.status !== "resolved").length,
                found = notes.filter(
                  (n) =>
                    n.alertId && g.alerts.some((a) => a.id === n.alertId) && (n.kind === "note" || n.kind === "status"),
                );
              return (
                <li key={g.key} className="break-inside-avoid px-5 py-3.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-semibold">{g.title}</span>
                    <Level of={g.severity} />
                    <span className="text-meta text-muted-foreground">
                      {g.alerts.length > 1 ? `${open} of ${g.alerts.length} still open` : STATUS[g.newest.status]}
                    </span>
                  </div>
                  <p className="mt-0.5 max-w-[95ch]">
                    {g.alerts.length > 1 && "The newest: "}
                    {g.newest.why}
                  </p>
                  {found.slice(0, 3).map((n) => (
                    <p key={n.id} className="mt-1 text-meta text-muted-foreground">
                      {n.author ?? "Waterline"}, {momentShort(n.at)}: {n.body}
                    </p>
                  ))}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-5 py-4">No alerts.</p>
        )}
      </Panel>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2 print:grid-cols-1">
        <Panel title="Day by day" flush>
          <Table className="max-sm:[&_:is(td,th)]:px-2 max-sm:[&_:is(td,th):first-child]:pl-4 max-sm:[&_:is(td,th):last-child]:pr-4">
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Day</TableHead>
                <TableHead className="text-right">In</TableHead>
                <TableHead className="text-right">Out</TableHead>
                <TableHead className="pr-5 text-right">Cash at the end</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {b.days.slice(-31).map((d) => (
                <TableRow key={d.day}>
                  <TableCell className="num pl-5">{dayShort(d.day)}</TableCell>
                  <TableCell className="num text-right">
                    <Fit kobo={d.moneyIn} />
                  </TableCell>
                  <TableCell className="num text-right">
                    <Fit kobo={d.moneyOut} />
                  </TableCell>
                  <TableCell
                    className={`num pr-5 text-right ${d.close < b.limits.floor ? "font-semibold text-risk" : ""}`}
                  >
                    {naira(d.close)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
        <Panel title="What money went on" flush>
          <Table className="max-sm:[&_:is(td,th)]:px-2 max-sm:[&_:is(td,th):first-child]:pl-4 max-sm:[&_:is(td,th):last-child]:pr-4">
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Payee or purpose</TableHead>
                <TableHead className="text-right">Paid</TableHead>
                <TableHead className="pr-5 text-right">Share</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shares(b.entries, "debit")
                .slice(0, 10)
                .map((s) => (
                  <TableRow key={s.name}>
                    <TableCell className="pl-5 whitespace-normal">{s.name}</TableCell>
                    <TableCell className="num text-right">{naira(s.amount)}</TableCell>
                    <TableCell className="num pr-5 text-right">{percent(s.percent)}</TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
        </Panel>
      </div>
      {written.length > 0 && (
        <Panel title={several ? `Notes and actions for ${b.name}` : "Notes and actions"} flush>
          <ul className="rows">
            {written.map((n) => (
              <li key={n.id} className="break-inside-avoid px-5 py-3">
                <p className="[overflow-wrap:anywhere] whitespace-pre-wrap">
                  {n.kind === "action" && <strong>{n.doneAt ? "Done: " : "To do: "}</strong>}
                  {n.body}
                </p>
                <p className="text-meta text-muted-foreground">
                  {n.author ?? "Waterline"}, {moment(n.at)}
                  {n.dueOn && `, due ${dayText(n.dueOn)}`}
                </p>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}

export default async function Report({ searchParams }: { searchParams: Promise<Query> }) {
  const { company } = await searchParams,
    v = await requireViewer(typeof company === "string" ? `/report?company=${encodeURIComponent(company)}` : "/report"),
    [books, alerts] = await Promise.all([myBooks(v), myAlerts(v)]),
    active = books.filter((b) => b.entries.length),
    // Someone who sees one company gets that one. A wrong address gives the choice, not an error.
    only = active.find((b) => b.id === company) ?? (active.length === 1 || v.role !== "lead" ? active[0] : undefined),
    list = only ? [only] : active;
  if (!list.length)
    return (
      <Page>
        <PageHead title="Report" />
        <Panel>
          <Nothing icon="file" title="There is nothing to report yet">
            A report needs imported transactions.
          </Nothing>
        </Panel>
      </Page>
    );
  const [insight, notes] = await Promise.all([
      shownInsight(v, books, alerts, only?.id ?? null),
      Promise.all(list.map((b) => notesFor(v, { companyId: b.id }))),
    ]),
    n = list.reduce((a, b) => a + b.entries.length, 0),
    upTo = latest(list)!;
  return (
    <Page className="max-w-[1080px]">
      <div className="no-print">
        <BackLink href={only ? `/companies/${only.id}` : "/"} label={only ? only.name : "Overview"} />
      </div>
      <PageHead
        title={only ? `${only.name}: monitoring report` : "Portfolio monitoring report"}
        sub={
          <>
            {v.institution}. From {count(n, "transaction")}, {dayText(list.map((b) => b.days[0].day).sort()[0])} to{" "}
            {moment(upTo)}. Made {moment(new Date())} by {v.name}.
          </>
        }
        actions={
          <div className="no-print flex flex-wrap items-center gap-2.5">
            {active.length > 1 && (
              <LinkTabs
                label="What the report covers"
                items={[
                  ...(v.role === "lead" ? [{ href: "/report", label: "Every company", on: !only }] : []),
                  ...active.map((b) => ({ href: `/report?company=${b.id}`, label: b.name, on: only === b })),
                ]}
              />
            )}
            <PrintButton />
          </div>
        }
      />
      {insight?.on && (insight.by === "rules" || !insight.current) && (
        <div className="no-print mb-4">
          <WriteInsight companyId={only?.id ?? null} again={insight.by === "ai"} />
        </div>
      )}
      <div className="grid grid-cols-1 gap-4">
        {insight && <InsightCard x={insight} companyId={only?.id ?? null} whole />}
        {list.map((b, i) => (
          <Company
            key={b.id}
            b={b}
            alerts={alerts.filter((a) => a.companyId === b.id)}
            notes={notes[i]}
            several={list.length > 1}
          />
        ))}
        <Panel title="How to read this">
          <div className="grid max-w-[95ch] gap-2">
            <p>
              Cash is our own estimate: the opening balance, plus money in, less money out, in the order the bank gives.
              It comes from alert emails, not from a bank statement. A payment the bank never emailed about is not in
              it.
            </p>
            <p>
              Accounts:{" "}
              {list
                .flatMap((b) =>
                  b.accounts.map(
                    (a) =>
                      `${b.name}, ${bankName(a.bank)} ending ${a.last4}, opened with ${naira(a.opening)} on ${dayText(a.openedOn)}`,
                  ),
                )
                .join(". ")}
              .
            </p>
            <p className="no-print">
              <Link href="/transactions" className="link">
                See every transaction with its email
              </Link>
            </p>
          </div>
        </Panel>
      </div>
    </Page>
  );
}
