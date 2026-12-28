import Link from "@/components/link";
import { redirect } from "next/navigation";
import { Accounts } from "@/components/accounts";
import { Attention } from "@/components/attention";
import { CashFlow } from "@/components/cash-flow";
import { Entries } from "@/components/entries";
import { InsightBrief } from "@/components/insight-card";
import { Kpis } from "@/components/kpis";
import { Deep, Page } from "@/components/page";
import { DeepLink, LinkButton, Nothing, PageHead, Panel } from "@/components/parts";
import { StartHere } from "@/components/start-here";
import { allDays } from "@/lib/ledger";
import { count } from "@/lib/money";
import { momentShort } from "@/lib/time";
import { latest, shortName } from "@/lib/words";
import { shownInsight } from "@/server/ai/shown";
import { requireViewer } from "@/server/auth";
import { stages } from "@/server/first-steps";
import { chartOf, myAlerts, myBooks, myMailboxes, register, totalChart, waiting } from "@/server/view";

export const metadata = { title: "Dashboard" };

export default async function Dashboard() {
  const v = await requireViewer("/"),
    [books, alerts, now, mailboxes] = await Promise.all([myBooks(v), myAlerts(v), waiting(v), myMailboxes(v)]),
    entries = register(books),
    lead = v.role === "lead",
    // The first steps: in a portfolio that has nothing in it yet, and in a new one until they are done.
    start =
      lead && (v.own || !entries.length) ? (
        <StartHere name={v.institution} stages={await stages(v, books, alerts, now.held)} />
      ) : null;

  // For someone who watches one company, that company's dashboard is the dashboard.
  if (books.length === 1 && entries.length && !lead) redirect(`/companies/${books[0].id}`);
  if (!entries.length)
    return (
      <Page>
        <PageHead
          title="Portfolio dashboard"
          sub={`${v.institution}: no transactions yet`}
          actions={
            lead && (
              <LinkButton href="/companies/new" icon="plus" variant="outline">
                Add a company
              </LinkButton>
            )
          }
        />
        {start ?? (
          <Panel>
            <Nothing icon="inbox" title="Nothing to show yet">
              Balances, cash flow, risk alerts and insights appear here once a monitoring lead has loaded transactions.
            </Nothing>
          </Panel>
        )}
        {books.length > 0 && (
          <div className="mt-4">
            <Accounts books={books} alerts={alerts} title="Company accounts" />
          </div>
        )}
      </Page>
    );

  const upTo = latest(books)!,
    days = allDays(books),
    several = books.length > 1,
    // An insight into every company is for people who see every company.
    about = lead && several ? null : (books.find((b) => b.entries.length) ?? books[0]).id,
    insight = await shownInsight(v, books, alerts, about);
  return (
    <>
      <Deep>
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div>
            <h1>Portfolio dashboard</h1>
            <p className="mt-1.5 text-meta text-deep-text">
              {v.institution}, {count(books.length, "company", "companies")}. Up to the latest transaction,{" "}
              <span className="num">{momentShort(upTo)}</span>
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5 max-sm:gap-2">
            {lead && (
              <>
                <DeepLink href="/companies/new" icon="plus">
                  Add a company
                </DeepLink>
                {/* A phone has it in the bar at the bottom. */}
                <DeepLink href="/import" icon="upload" className="max-sm:hidden">
                  Import notifications
                </DeepLink>
              </>
            )}
            <DeepLink href="/report" icon="file">
              Portfolio report
            </DeepLink>
          </div>
        </div>
        <Kpis books={books} alerts={alerts} />
      </Deep>
      <Page className="pt-4 lg:pt-4">
        {start && <div className="mb-4">{start}</div>}
        <div className="grid grid-cols-1 items-start gap-4 @5xl:grid-cols-[minmax(0,1fr)_360px]">
          <CashFlow chart={several ? totalChart(books) : chartOf(books[0])} days={days} />
          <Attention
            alerts={alerts}
            held={now.held}
            silent={mailboxes.flatMap((m) =>
              m.troubleAt && !m.pausedAt ? [{ address: m.address, since: m.troubleAt }] : [],
            )}
            most={now.held ? 4 : 5}
            nameOf={several ? (id) => shortName(books.find((b) => b.id === id)?.name ?? "") : undefined}
          />
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4">
          <Accounts
            books={books}
            alerts={alerts}
            title="Company accounts"
            action={
              lead && (
                <LinkButton href="/companies/new" icon="plus" variant="outline">
                  Add a company
                </LinkButton>
              )
            }
          />
          {insight && <InsightBrief x={insight} companyId={about} />}
          <Panel
            title="Recent transactions"
            flush
            action={
              <Link href="/transactions" className="link">
                All {entries.length}
              </Link>
            }
          >
            <Entries rows={entries.slice(0, 8)} from={several ? "company" : "account"} />
          </Panel>
        </div>
      </Page>
    </>
  );
}
