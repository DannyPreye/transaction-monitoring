import Link from "@/components/link";
import { redirect } from "next/navigation";
import { Attention } from "@/components/attention";
import { CompanyTide } from "@/components/company-tide";
import { DayBars } from "@/components/day-bars";
import { Entries } from "@/components/entries";
import { InsightCard } from "@/components/insight-card";
import { Deep, Page } from "@/components/page";
import { LinkButton, Nothing, PageHead, Panel, Stat } from "@/components/parts";
import { Waterline } from "@/components/waterline";
import { blocks } from "@/lib/chart";
import { totals } from "@/lib/ledger";
import { count, naira, nairaChange } from "@/lib/money";
import { momentShort } from "@/lib/time";
import { cashNow, latest, shortName, standing } from "@/lib/words";
import { StartHere } from "@/components/start-here";
import { shownInsight } from "@/server/ai/shown";
import { requireViewer } from "@/server/auth";
import { stages } from "@/server/practice";
import { allDays, myAlerts, myBooks, register, totalChart, waiting } from "@/server/view";

export const metadata = { title: "Overview" };

export default async function Overview() {
  const v = await requireViewer("/"),
    [books, alerts, now] = await Promise.all([myBooks(v), myAlerts(v), waiting(v)]),
    entries = register(books),
    start = v.practice && v.role === "lead" ? <StartHere stages={await stages(v, alerts, now.held)} /> : null;

  // For someone who watches one company, that company is the overview.
  if (books.length === 1 && entries.length && v.role !== "lead") redirect(`/companies/${books[0].id}`);
  if (!entries.length)
    return (
      <Page>
        <PageHead
          title="Nothing imported yet"
          sub={`${v.institution}, ${count(books.length, "company", "companies")} set up`}
        />
        {start ?? (
          <Panel>
            <Nothing
              icon="inbox"
              title="Start with your bank alert emails"
              action={
                v.role === "lead" && (
                  <LinkButton href="/import" icon="upload">
                    Import emails
                  </LinkButton>
                )
              }
            >
              Choose the mailbox file or the table of raw emails. Balances, alerts and history appear here as soon as
              they are read.
            </Nothing>
          </Panel>
        )}
        <div className="mt-4 grid gap-4">
          {books.map((b) => (
            <CompanyTide key={b.id} b={b} />
          ))}
        </div>
      </Page>
    );

  const t = totals(entries),
    upTo = latest(books)!,
    days = allDays(books),
    several = books.length > 1,
    // A summary of every company is for people who see every company. Anyone else gets the one of their first company.
    about = v.role === "lead" && several ? null : (books.find((b) => b.entries.length) ?? books[0]).id,
    insight = await shownInsight(v, books, alerts, about);
  return (
    <>
      <Deep>
        <div className="grid grid-cols-1 items-end gap-x-10 gap-y-7 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div>
            <h1 className="text-lg font-medium tracking-normal text-deep-text">
              {several ? `Cash across ${books.length} companies` : `Cash at ${books[0].name}`}
            </h1>
            <div className="fig mt-2 text-[clamp(2.9rem,2rem+4vw,4.5rem)]">
              {naira(books.reduce((a, b) => a + cashNow(b), 0))}
            </div>
            <p className="mt-2 text-meta text-deep-text">
              Our estimate from {count(t.count, "transaction")}, up to {momentShort(upTo)}
            </p>
            <div className="mt-5 grid max-w-[52ch] gap-1.5 text-base">
              {books.map((b) => (
                <p key={b.id}>{standing(b)}</p>
              ))}
            </div>
          </div>
          <Waterline {...totalChart(books)} floor={several ? 0 : books[0].limits.floor} height={210} night />
        </div>
      </Deep>
      <Page>
        {start && <div className="mb-4">{start}</div>}
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_350px]">
          <aside className="grid grid-cols-1 gap-4 xl:top-19 xl:[@media(min-height:860px)]:sticky xl:col-start-2 xl:row-start-1">
            <Attention
              alerts={alerts}
              held={now.held}
              nameOf={several ? (id) => shortName(books.find((b) => b.id === id)?.name ?? "") : undefined}
            />
          </aside>
          <div className="grid grid-cols-1 min-w-0 gap-4 xl:col-start-1 xl:row-start-1">
            {books.map((b) => (
              <CompanyTide key={b.id} b={b} />
            ))}
            {insight && <InsightCard x={insight} companyId={about} />}
            <Panel
              title="Money in and out, day by day"
              note="Choose a day, or drag across several, to see the transactions"
            >
              <div className="mb-6 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
                <Stat label="Money in" value={naira(t.moneyIn)} note={count(t.countIn, "payment")} dot="bg-water" />
                <Stat label="Money out" value={naira(t.moneyOut)} note={count(t.countOut, "payment")} dot="bg-buoy" />
                <Stat label="Net" value={nairaChange(t.net)} note={t.net < 0 ? "More went out" : "More came in"} />
                <Stat
                  label="Transactions"
                  value={t.count.toLocaleString("en-US")}
                  note={`over ${count(days.length, "day")}`}
                />
              </div>
              <DayBars blocks={blocks(days)} />
            </Panel>
          </div>
        </div>
        <Panel
          className="mt-4"
          title="Latest transactions"
          flush
          action={
            <Link href="/transactions" className="link">
              All {t.count}
            </Link>
          }
        >
          <Entries rows={entries.slice(0, 8)} from={several ? "company" : undefined} />
        </Panel>
      </Page>
    </>
  );
}
