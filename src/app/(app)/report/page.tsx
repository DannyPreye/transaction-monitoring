import Link from "@/components/link";
import { InsightCard } from "@/components/insight-card";
import { Page } from "@/components/page";
import { BackLink, Fit, Level, LinkTabs, Nothing, PageHead, Panel, Stat, TIGHT } from "@/components/parts";
import { PrintButton } from "@/components/print-button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Key, Waterline } from "@/components/waterline";
import { bankName } from "@/lib/banks";
import type { Query } from "@/lib/filters";
import { groupAlerts } from "@/lib/groups";
import { ruleById } from "@/lib/rules";
import { bankCheck, totals } from "@/lib/ledger";
import { count, naira, nairaChange, percent } from "@/lib/money";
import { shares } from "@/lib/shares";
import { dayShort, dayText, moment, momentShort } from "@/lib/time";
import { cashNow, latest, standing, STATUS } from "@/lib/words";
import { shownInsight } from "@/server/ai/shown";
import { requireViewer } from "@/server/auth";
import type { CompanyBooks } from "@/server/books";
import { notesFor } from "@/server/records";
import { chartOf, myAlerts, myBooks, type AlertRow } from "@/server/view";

export const metadata = { title: "Reports" };
type Notes = Awaited<ReturnType<typeof notesFor>>;

/** Every company added together, then one line for each. */
function Totals({ books, alerts }: { books: CompanyBooks[]; alerts: AlertRow[] }) {
  const t = totals(books.flatMap((b) => b.entries)),
    open = (id?: string) => alerts.filter((a) => a.status !== "resolved" && (!id || a.companyId === id)).length;
  return (
    <Panel title="Portfolio totals" flush>
      <div className="grid grid-cols-2 gap-x-6 gap-y-5 px-5 py-5 sm:grid-cols-3 @5xl:grid-cols-6 print:grid-cols-3">
        <Stat label="Estimated balance" value={naira(books.reduce((a, b) => a + cashNow(b), 0))} />
        <Stat label="Total inflows" value={naira(t.moneyIn)} note={count(t.countIn, "credit")} />
        <Stat label="Total outflows" value={naira(t.moneyOut)} note={count(t.countOut, "debit")} />
        <Stat label="Net cash flow" value={nairaChange(t.net)} />
        <Stat label="Transactions" value={t.count.toLocaleString("en-US")} />
        <Stat label="Outstanding risk alerts" value={open().toLocaleString("en-US")} />
      </div>
      <div className="border-t">
        <Table className={TIGHT}>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-5">Company</TableHead>
              <TableHead className="text-right">Inflows</TableHead>
              <TableHead className="text-right">Outflows</TableHead>
              <TableHead className="text-right">Estimated balance</TableHead>
              <TableHead className="text-right max-sm:hidden">Minimum threshold</TableHead>
              <TableHead className="pr-5 text-right max-sm:hidden">Outstanding alerts</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {books.map((b) => {
              const own = totals(b.entries);
              return (
                <TableRow key={b.id}>
                  <TableCell className="pl-5 font-semibold [overflow-wrap:anywhere] whitespace-normal">
                    {b.name}
                  </TableCell>
                  <TableCell className="num text-right">
                    <Fit kobo={own.moneyIn} />
                  </TableCell>
                  <TableCell className="num text-right">
                    <Fit kobo={own.moneyOut} />
                  </TableCell>
                  <TableCell
                    className={`num text-right font-semibold ${cashNow(b) < b.limits.floor ? "text-risk" : ""}`}
                  >
                    <Fit kobo={cashNow(b)} />
                  </TableCell>
                  <TableCell className="num text-right max-sm:hidden">
                    {b.limits.floor ? naira(b.limits.floor) : "Not set"}
                  </TableCell>
                  <TableCell className="num pr-5 text-right max-sm:hidden">{open(b.id)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </Panel>
  );
}

/** One company on paper: figures, chart, risk alerts with what was found, days, payees, observations and actions. */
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
        title={several ? b.name : "Financial position"}
        note={`${standing(b)} ${given ? `${agree} of ${given} bank-reported balances match the estimate.` : "The bank has reported no balance yet."}`}
      >
        <div className="mb-7 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 @5xl:grid-cols-6 print:grid-cols-3">
          <Stat label="Estimated balance" value={naira(cashNow(b))} />
          <Stat label="Total inflows" value={naira(t.moneyIn)} note={count(t.countIn, "credit")} />
          <Stat label="Total outflows" value={naira(t.moneyOut)} note={count(t.countOut, "debit")} />
          <Stat label="Net cash flow" value={nairaChange(t.net)} />
          <Stat label="Transactions" value={t.count.toLocaleString("en-US")} />
          <Stat
            label="Lowest balance"
            value={naira(low)}
            note={`Minimum ${b.limits.floor ? naira(b.limits.floor) : "not set"}`}
          />
        </div>
        <Waterline {...chart} height={200} />
        <div className="mt-3 pl-[60px]">
          <Key floor={b.limits.floor > 0} flags={chart.flags} />
        </div>
      </Panel>
      <Panel title={several ? `Risk alerts at ${b.name}` : "Risk alerts"} flush>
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
                    <span className="font-semibold">{ruleById(g.rule)?.name ?? g.title}</span>
                    <Level of={g.severity} />
                    <span className="text-meta text-muted-foreground">
                      {g.alerts.length > 1 ? `${open} of ${g.alerts.length} outstanding` : STATUS[g.newest.status]}
                    </span>
                  </div>
                  <p className="mt-0.5 max-w-[95ch]">
                    {g.title}. {g.alerts.length > 1 && "The newest: "}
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
          <p className="px-5 py-4">No risk alerts.</p>
        )}
      </Panel>
      <div className="grid grid-cols-1 items-start gap-4 @4xl:grid-cols-2 print:grid-cols-1">
        <Panel title="Cash flow by day" flush>
          <Table className={TIGHT}>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Day</TableHead>
                <TableHead className="text-right">Inflows</TableHead>
                <TableHead className="text-right">Outflows</TableHead>
                <TableHead className="pr-5 text-right">Balance at the end</TableHead>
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
                    <Fit kobo={d.close} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
        <Panel title="Where outflows go" flush>
          <Table className={TIGHT}>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Counterparty or purpose</TableHead>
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
                    <TableCell className="num text-right">
                      <Fit kobo={s.amount} />
                    </TableCell>
                    <TableCell className="num pr-5 text-right">{percent(s.percent)}</TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
        </Panel>
      </div>
      {written.length > 0 && (
        <Panel title={several ? `Observations and actions for ${b.name}` : "Observations and actions"} flush>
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
        <PageHead title="Reports" />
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
        <BackLink href={only ? `/companies/${only.id}` : "/"} label={only ? only.name : "Dashboard"} />
      </div>
      <PageHead
        title={only ? `${only.name} monitoring report` : "Portfolio monitoring report"}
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
                  ...(v.role === "lead" ? [{ href: "/report", label: "Whole portfolio", on: !only }] : []),
                  ...active.map((b) => ({ href: `/report?company=${b.id}`, label: b.name, on: only === b })),
                ]}
              />
            )}
            <PrintButton />
          </div>
        }
      />
      {insight?.on && (insight.by === "rules" || !insight.current) && (
        <p className="no-print mb-4 text-muted-foreground">
          {insight.by === "rules"
            ? "AI has not written the insights in this report yet."
            : "The figures have changed since AI wrote the insights in this report."}{" "}
          <Link href={only ? `/insights?about=${only.id}` : "/insights"} className="link">
            Update them on the AI insights page
          </Link>
        </p>
      )}
      <div className="grid grid-cols-1 gap-4">
        {list.length > 1 && <Totals books={list} alerts={alerts} />}
        {insight && (
          <InsightCard x={insight} companyId={only?.id ?? null} name={only ? only.name : "the portfolio"} paper />
        )}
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
              Estimated balances are worked out by the app: the opening balance, plus credits, less debits, in time
              order. They come from the bank’s notification emails, not from a bank statement. A payment the bank never
              emailed about is not in them.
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
