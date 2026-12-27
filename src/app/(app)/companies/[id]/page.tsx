import Link from "next/link";
import { Attention } from "@/components/attention";
import { BankSays } from "@/components/company-tide";
import { DayBars } from "@/components/day-bars";
import { Entries } from "@/components/entries";
import { Gauge } from "@/components/gauge";
import { Icon } from "@/components/icons";
import { InsightCard } from "@/components/insight-card";
import { NoteForm, NoteList } from "@/components/notes";
import { Deep, Page } from "@/components/page";
import { BackLink, Facts, Fit, LinkButton, Nothing, Panel, Stat } from "@/components/parts";
import { RefChip } from "@/components/ref-chip";
import { ShareList } from "@/components/share-list";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Key, Waterline } from "@/components/waterline";
import { bankName } from "@/lib/banks";
import { blocks } from "@/lib/chart";
import { bankCheck, totals } from "@/lib/ledger";
import { count, naira, nairaChange } from "@/lib/money";
import { shares } from "@/lib/shares";
import { dayOf, dayShort, dayText, momentShort } from "@/lib/time";
import { cashNow, room, standing } from "@/lib/words";
import { shownInsight } from "@/server/ai/shown";
import { requireViewer } from "@/server/auth";
import { notesFor, orMissing } from "@/server/records";
import { chartOf, chip, myAlerts, myBooks, oneBook, register } from "@/server/view";

export const metadata = { title: "Company" };

export default async function Company({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params,
    v = await requireViewer(`/companies/${id}`),
    b = await orMissing(oneBook(v, id)),
    [alerts, notes, all] = await Promise.all([myAlerts(v), notesFor(v, { companyId: id }), myBooks(v)]),
    mine = alerts.filter((a) => a.companyId === id),
    insight = await shownInsight(v, all, alerts, id),
    t = totals(b.entries),
    chart = chartOf(b),
    left = room(b),
    low = b.entries.reduce<(typeof b.entries)[number] | null>((a, e) => (!a || e.total < a.total ? e : a), null),
    largest = b.entries.filter((e) => e.kind === "debit").sort((x, y) => y.amount - x.amount)[0],
    checks = b.accounts.map((a) => bankCheck(b.entries.filter((e) => e.accountId === a.id))),
    given = checks.reduce((a, c) => a + c.given, 0),
    agree = checks.reduce((a, c) => a + c.agree, 0),
    last = b.entries.at(-1);
  return (
    <>
      <Deep>
        <div className="mb-2 flex items-center justify-between gap-4 text-meta">
          {all.length > 1 ? <BackLink href="/" label="Overview" deep /> : <span />}
          {b.entries.length > 0 && (
            <Link
              href={`/report?company=${id}`}
              className="inline-flex min-h-9 items-center gap-1.5 font-medium text-deep-text hover:text-white"
            >
              <Icon name="file" size={16} />
              Report
            </Link>
          )}
        </div>
        <div className="grid grid-cols-1 items-end gap-x-10 gap-y-7 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
          <div className="min-w-0">
            <div className="flex items-center gap-3.5">
              <Gauge total={cashNow(b)} floor={b.limits.floor} size={46} night />
              <h1>{b.name}</h1>
            </div>
            <div className="mt-5 text-meta text-deep-text">
              Cash, our estimate{last && `, up to ${momentShort(last.at)}`}
            </div>
            <div className="fig mt-1.5 text-[clamp(2.7rem,2rem+3vw,4rem)]">{naira(cashNow(b))}</div>
            <p className="mt-4 max-w-[46ch] text-base">
              {standing(b)}
              {left && left.left >= 0 && (
                <>
                  {" "}
                  {left.payments
                    ? `That leaves room for about ${count(left.payments, "more payment")} of the usual size, ${naira(left.usual)}.`
                    : `One more payment of the usual size, ${naira(left.usual)}, would take it under.`}
                </>
              )}
            </p>
            <div className="mt-5 grid gap-2 border-t border-white/15 pt-4">
              <div className="-mb-1 text-meta font-semibold">The bank says</div>
              <BankSays b={b} night />
            </div>
          </div>
          {b.entries.length > 0 && (
            <div>
              <Waterline {...chart} height={300} night />
              <div className="mt-4 pl-[60px]">
                <Key night floor={b.limits.floor > 0} flags={chart.flags} />
              </div>
            </div>
          )}
        </div>
      </Deep>
      <Page>
        {!b.entries.length ? (
          <Panel>
            <Nothing
              icon="tide"
              title="No transactions yet"
              action={
                v.role === "lead" && (
                  <LinkButton href="/import" icon="upload">
                    Import emails
                  </LinkButton>
                )
              }
            >
              This company starts at {naira(b.opening)} on {dayText(b.openedOn)}. Its history appears after an import.
            </Nothing>
          </Panel>
        ) : (
          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_370px]">
            <div className="grid min-w-0 grid-cols-1 gap-4 max-xl:contents">
              {insight && (
                <div className="min-w-0 max-xl:-order-2">
                  <InsightCard x={insight} companyId={id} />
                </div>
              )}
              <Panel
                title="Money in and out, day by day"
                note="Choose a day, or drag across several, to see the transactions"
              >
                <div className="mb-6 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
                  <Stat label="Money in" value={naira(t.moneyIn)} note={count(t.countIn, "payment")} dot="bg-water" />
                  <Stat label="Money out" value={naira(t.moneyOut)} note={count(t.countOut, "payment")} dot="bg-buoy" />
                  <Stat label="Net" value={nairaChange(t.net)} note={t.net < 0 ? "More went out" : "More came in"} />
                  <Stat label="Transactions" value={String(t.count)} note={`over ${count(b.days.length, "day")}`} />
                </div>
                <DayBars blocks={blocks(b.days)} half={72} filters={{ company: id }} />
                <details className="mt-5">
                  <summary className="link w-fit">Show the figures for each day</summary>
                  <div className="-mx-5 mt-3">
                    <Table className="max-sm:[&_:is(td,th)]:px-2 max-sm:[&_:is(td,th):first-child]:pl-4 max-sm:[&_:is(td,th):last-child]:pr-4">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Day</TableHead>
                          <TableHead className="text-right">In</TableHead>
                          <TableHead className="text-right">Out</TableHead>
                          <TableHead className="text-right max-sm:hidden">Net</TableHead>
                          <TableHead className="text-right">Lowest</TableHead>
                          <TableHead className="text-right">At the end</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {b.days.map((d) => (
                          <TableRow key={d.day}>
                            <TableCell className="num">{dayShort(d.day)}</TableCell>
                            <TableCell className="num text-right">
                              <Fit kobo={d.moneyIn} />
                            </TableCell>
                            <TableCell className="num text-right">
                              <Fit kobo={d.moneyOut} />
                            </TableCell>
                            <TableCell className="num text-right max-sm:hidden">{nairaChange(d.net)}</TableCell>
                            <TableCell
                              className={`num text-right ${d.low < b.limits.floor ? "font-semibold text-risk" : ""}`}
                            >
                              <Fit kobo={d.low} />
                            </TableCell>
                            <TableCell className="num text-right">
                              <Fit kobo={d.close} />
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </details>
              </Panel>
              <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
                <Panel title="What money went on" note="The bank’s emails give a purpose more often than a name">
                  <ShareList shares={shares(b.entries, "debit")} type="debit" company={id} />
                </Panel>
                <Panel title="Where money came from" note="The bank’s emails give a purpose more often than a name">
                  <ShareList shares={shares(b.entries, "credit")} type="credit" company={id} />
                </Panel>
              </div>
              <Panel
                title="Latest transactions"
                flush
                action={
                  <Link href={`/transactions?company=${id}`} className="link">
                    All {t.count}
                  </Link>
                }
              >
                <Entries rows={register([b]).slice(0, 8)} />
              </Panel>
            </div>
            <aside className="grid grid-cols-1 gap-4 max-xl:contents">
              <div className="min-w-0 max-xl:-order-1">
                <Attention alerts={mine} held={0} company={id} />
              </div>
              <Panel title="Worth knowing">
                <Facts
                  items={[
                    low && [
                      "Lowest point",
                      <span key="l" className="inline-flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
                        <span className={low.total < b.limits.floor ? "text-risk" : ""}>{naira(low.total)}</span>
                        <RefChip chip={chip(low)} />
                      </span>,
                    ],
                    largest && [
                      "Largest payment out",
                      <span key="p" className="inline-flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
                        {naira(largest.amount)}
                        <RefChip chip={chip(largest)} />
                      </span>,
                    ],
                    ["Minimum balance", b.limits.floor ? naira(b.limits.floor) : "none set"],
                    ["Balances that match the bank", given ? `${agree} of ${given}` : "none given yet"],
                    ...b.accounts.map(
                      (a) =>
                        [`${bankName(a.bank)} ••${a.last4} opened`, `${naira(a.opening)}, ${dayShort(a.openedOn)}`] as [
                          string,
                          string,
                        ],
                    ),
                  ]}
                />
                {v.role === "lead" && (
                  <Link href={`/settings?company=${id}`} className="link mt-3 inline-block">
                    Change this company’s limits
                  </Link>
                )}
              </Panel>
              <Panel title="Notes and actions" id="notes">
                <NoteForm on={{ companyId: id }} />
                <div className="mt-5 border-t pt-4">
                  <NoteList notes={notes} today={dayOf(new Date())} />
                </div>
              </Panel>
            </aside>
          </div>
        )}
      </Page>
    </>
  );
}
