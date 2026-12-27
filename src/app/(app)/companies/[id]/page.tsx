import Link from "@/components/link";
import { Accounts } from "@/components/accounts";
import { Attention } from "@/components/attention";
import { CashFlow } from "@/components/cash-flow";
import { Entries } from "@/components/entries";
import { Gauge } from "@/components/gauge";
import { InsightBrief } from "@/components/insight-card";
import { Kpis } from "@/components/kpis";
import { NoteForm, NoteList } from "@/components/notes";
import { Deep, Page } from "@/components/page";
import { DeepLink, Facts, LinkButton, Nothing, Panel } from "@/components/parts";
import { RefChip } from "@/components/ref-chip";
import { SpentOn } from "@/components/spent-on";
import { bankName } from "@/lib/banks";
import { count, naira } from "@/lib/money";
import { dayOf, dayText, momentShort } from "@/lib/time";
import { cashNow, room, standing } from "@/lib/words";
import { shownInsight } from "@/server/ai/shown";
import { requireViewer } from "@/server/auth";
import { notesFor, orMissing } from "@/server/records";
import { chartOf, chip, myAlerts, myBooks, oneBook, register } from "@/server/view";

export const metadata = { title: "Company profile" };

export default async function Company({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params,
    v = await requireViewer(`/companies/${id}`),
    b = await orMissing(oneBook(v, id)),
    [alerts, notes, all] = await Promise.all([myAlerts(v), notesFor(v, { companyId: id }), myBooks(v)]),
    mine = alerts.filter((a) => a.companyId === id),
    insight = await shownInsight(v, all, alerts, id),
    left = room(b),
    low = b.entries.reduce<(typeof b.entries)[number] | null>((a, e) => (!a || e.total < a.total ? e : a), null),
    largest = b.entries.filter((e) => e.kind === "debit").sort((x, y) => y.amount - x.amount)[0],
    last = b.entries.at(-1);
  return (
    <>
      <Deep>
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="flex min-w-0 items-center gap-3.5">
            <Gauge total={cashNow(b)} floor={b.limits.floor} size={46} night />
            <div className="min-w-0">
              <h1>{b.name}</h1>
              <p className="mt-1.5 text-meta text-deep-text">
                {b.accounts.map((a) => `${bankName(a.bank)} ••${a.last4}`).join(", ")}
                {last && (
                  <>
                    . Up to the latest transaction, <span className="num">{momentShort(last.at)}</span>
                  </>
                )}
              </p>
            </div>
          </div>
          {last && (
            <div className="flex flex-wrap gap-2.5">
              <DeepLink href={`/insights?about=${id}`} icon="compass">
                AI insight
              </DeepLink>
              <DeepLink href={`/report?company=${id}`} icon="file">
                Company report
              </DeepLink>
            </div>
          )}
        </div>
        {last && <Kpis books={[b]} alerts={mine} company={id} />}
      </Deep>
      <Page className="pt-4 lg:pt-4">
        {!last ? (
          <Panel>
            <Nothing
              icon="tide"
              title="No transactions yet"
              action={
                v.role === "lead" && (
                  <LinkButton href="/import" icon="upload">
                    Import notifications
                  </LinkButton>
                )
              }
            >
              This company starts at {naira(b.opening)} on {dayText(b.openedOn)}. Its history appears after an import.
            </Nothing>
          </Panel>
        ) : (
          <div className="grid grid-cols-1 gap-4">
            <div className="grid grid-cols-1 items-start gap-4 @5xl:grid-cols-[minmax(0,1fr)_360px]">
              <div className="grid min-w-0 grid-cols-1 gap-4">
                <CashFlow chart={chartOf(b)} days={b.days} company={id} />
              </div>
              <Attention alerts={mine} company={id} most={5} />
            </div>
            <Accounts books={[b]} alerts={mine} title="Account balances" own />
            <Panel
              title="Liquidity"
              action={
                v.role === "lead" && (
                  <Link href={`/settings?company=${id}`} className="link">
                    Change the thresholds
                  </Link>
                )
              }
            >
              <div className="grid grid-cols-1 gap-x-10 gap-y-4 @4xl:grid-cols-2">
                <p className="max-w-[60ch]">
                  {standing(b)}
                  {left && left.left >= 0 && (
                    <>
                      {" "}
                      {left.payments
                        ? `That leaves room for about ${count(left.payments, "more payment")} of the usual size, ${naira(left.usual)}.`
                        : `One more payment of the usual size, ${naira(left.usual)}, would take it below.`}
                    </>
                  )}
                </p>
                <Facts
                  items={[
                    low && [
                      "Lowest balance",
                      <span key="l" className="inline-flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
                        <span className={low.total < b.limits.floor ? "text-risk" : ""}>{naira(low.total)}</span>
                        <RefChip chip={chip(low)} />
                      </span>,
                    ],
                    largest && [
                      "Largest outgoing transfer",
                      <span key="p" className="inline-flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
                        {naira(largest.amount)}
                        <RefChip chip={chip(largest)} />
                      </span>,
                    ],
                    ["Large outgoing transfer threshold", b.limits.large ? naira(b.limits.large) : "not set"],
                  ]}
                />
              </div>
            </Panel>
            {insight && <InsightBrief x={insight} companyId={id} />}
            <Panel
              title="Recent transactions"
              flush
              action={
                <Link href={`/transactions?company=${id}`} className="link">
                  All {b.entries.length}
                </Link>
              }
            >
              <Entries rows={register([b]).slice(0, 8)} from="account" />
            </Panel>
            <div className="grid grid-cols-1 items-start gap-4 @4xl:grid-cols-2">
              <SpentOn title="Where outflows go" entries={b.entries} type="debit" company={id} />
              <SpentOn title="Where inflows come from" entries={b.entries} type="credit" company={id} />
            </div>
            <Panel title="Observations and actions" id="notes">
              <div className="grid grid-cols-1 gap-x-10 gap-y-5 @4xl:grid-cols-[360px_minmax(0,1fr)]">
                <NoteForm on={{ companyId: id }} />
                <div className="@max-4xl:border-t @max-4xl:pt-4">
                  <NoteList notes={notes} today={dayOf(new Date())} />
                </div>
              </div>
            </Panel>
          </div>
        )}
      </Page>
    </>
  );
}
