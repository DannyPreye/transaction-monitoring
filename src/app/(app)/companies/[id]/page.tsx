import Link from "@/components/link";
import { Accounts } from "@/components/accounts";
import { AddAccount } from "@/components/add-account";
import { Attention } from "@/components/attention";
import { CashFlow } from "@/components/cash-flow";
import { Entries } from "@/components/entries";
import { Gauge } from "@/components/gauge";
import { StartForm } from "@/components/company-edit";
import { Icon } from "@/components/icons";
import { InsightBrief } from "@/components/insight-card";
import { Kpis } from "@/components/kpis";
import { Loader } from "@/components/loader";
import { NoteForm, NoteList } from "@/components/notes";
import { Deep, Page } from "@/components/page";
import { DeepLink, Facts, Nothing, Panel } from "@/components/parts";
import { RefChip } from "@/components/ref-chip";
import { SpentOn } from "@/components/spent-on";
import { bankName } from "@/lib/banks";
import { count, naira } from "@/lib/money";
import { dayOf, dayText, momentShort } from "@/lib/time";
import { cashNow, room, standing } from "@/lib/words";
import { shownInsight } from "@/server/ai/shown";
import { requireViewer } from "@/server/auth";
import { heldAbout, notesFor, orMissing } from "@/server/records";
import { chartOf, chip, myAlerts, myBanks, myBooks, oneBook, register } from "@/server/view";

export const metadata = { title: "Company profile" };

export default async function Company({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params,
    v = await requireViewer(`/companies/${id}`),
    b = await orMissing(oneBook(v, id)),
    lead = v.role === "lead",
    [alerts, notes, all, held, banks] = await Promise.all([
      myAlerts(v),
      notesFor(v, { companyId: id }),
      myBooks(v),
      heldAbout(v, b),
      myBanks(v),
    ]),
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
          <div className="flex flex-wrap gap-2.5">
            {last && (
              <>
                <DeepLink href={`/insights?about=${id}`} icon="compass">
                  AI insight
                </DeepLink>
                <DeepLink href={`/report?company=${id}`} icon="file">
                  Company report
                </DeepLink>
              </>
            )}
            {lead && (
              <>
                {last && (
                  <DeepLink href={`/import?company=${id}`} icon="upload">
                    Load more
                  </DeepLink>
                )}
                <DeepLink href={`/companies/${id}/edit`} icon="edit">
                  Edit
                </DeepLink>
              </>
            )}
          </div>
        </div>
        {last && <Kpis books={[b]} alerts={mine} company={id} />}
      </Deep>
      <Page className="pt-4 lg:pt-4">
        {held.early.map(({ account: a, n, first, worked }) => (
          <Panel
            key={a.id}
            className="mb-4 border-amber/40 bg-amber-wash"
            title={`${count(n, "payment")} not counted yet`}
            note={`${n === 1 ? "It is" : "They are"} from before ${dayText(a.openedOn)}, the day the opening balance of ${bankName(a.bank)} ••${a.last4} is for. To count ${n === 1 ? "it" : "them"}, start the account earlier.`}
          >
            <StartForm
              // Drawn afresh when another file changes what it suggests.
              key={`${n}${worked?.opening}`}
              id={a.id}
              opening={worked && worked.opening >= 0 ? (worked.opening / 100).toLocaleString("en-US") : ""}
              openedOn={worked?.day ?? dayOf(first)}
              hint={
                worked
                  ? `Worked out from the first balance the bank gives. ${worked.fits} of ${worked.given} agree with it. Check it against a statement`
                  : "The balance before the first of these payments"
              }
            />
          </Panel>
        ))}
        {held.total > held.early.reduce((a, x) => a + x.n, 0) && (
          <Link
            href="/held"
            className="mb-4 flex items-center gap-3 rounded-xl border border-amber/30 bg-amber-wash px-4 py-3 hover:border-amber"
          >
            <Icon name="inbox" className="shrink-0 text-amber" />
            <span className="font-semibold">
              {count(held.total - held.early.reduce((a, x) => a + x.n, 0), "notification")} about this company to review
            </span>
          </Link>
        )}
        {!last ? (
          <Panel
            title={lead ? "Load its transactions" : "No transactions yet"}
            note={`It starts with ${naira(b.opening)} on ${dayText(b.openedOn)}. Everything on this page fills in from what is loaded.`}
          >
            {lead ? (
              <Loader
                stay
                banks={banks.map((x) => x.name)}
                accounts={b.accounts.map((a) => ({
                  id: a.id,
                  label: `${bankName(a.bank)} ••${a.last4}`,
                  bank: a.bank,
                }))}
              />
            ) : (
              <Nothing icon="tide" title="Nothing has been loaded for this company" />
            )}
          </Panel>
        ) : (
          <div className="grid grid-cols-1 gap-4">
            <div className="grid grid-cols-1 items-start gap-4 @5xl:grid-cols-[minmax(0,1fr)_360px]">
              <div className="grid min-w-0 grid-cols-1 gap-4">
                <CashFlow chart={chartOf(b)} days={b.days} company={id} />
              </div>
              <Attention alerts={mine} company={id} most={5} />
            </div>
            <Accounts
              books={[b]}
              alerts={mine}
              title="Account balances"
              own
              action={lead && <AddAccount to={b} banks={banks} label="Add a bank account" />}
            />
            <Panel
              title="Liquidity"
              action={
                lead && (
                  <Link href={`/companies/${id}/edit`} className="link">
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
                        <span className={`num ${low.total < b.limits.floor ? "text-risk" : ""}`}>
                          {naira(low.total)}
                        </span>
                        <RefChip chip={chip(low)} />
                      </span>,
                    ],
                    largest && [
                      "Largest outgoing transfer",
                      <span key="p" className="inline-flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
                        <span className="num">{naira(largest.amount)}</span>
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
