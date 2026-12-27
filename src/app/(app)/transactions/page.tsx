import Link from "@/components/link";
import { DayBars } from "@/components/day-bars";
import { Entries } from "@/components/entries";
import { FilterBar } from "@/components/filter-bar";
import { Page } from "@/components/page";
import { LinkButton, Nothing, PageHead, Panel, Stat } from "@/components/parts";
import { Button } from "@/components/ui/button";
import { addressFor, anyFilter } from "@/lib/address";
import { bankName } from "@/lib/banks";
import { blocks } from "@/lib/chart";
import { filtersOf, fits, type Query } from "@/lib/filters";
import { byDay, totals } from "@/lib/ledger";
import { count, naira, nairaChange } from "@/lib/money";
import { requireViewer } from "@/server/auth";
import { allDays, myAlerts, myBooks, register, waiting } from "@/server/view";

export const metadata = { title: "Transactions" };
const PER_PAGE = 50;

export default async function Transactions({ searchParams }: { searchParams: Promise<Query> }) {
  const f = filtersOf(await searchParams),
    v = await requireViewer(addressFor(f)),
    [books, alerts, now] = await Promise.all([myBooks(v), myAlerts(v), waiting(v)]),
    all = register(books),
    // The bars count every day that fits the other filters, so they show where to look next.
    anyDay = all.filter((e) => fits({ ...f, from: null, to: null }, e.companyId, e)),
    found = anyDay.filter((e) => fits(f, e.companyId, e)),
    t = totals(found),
    pages = Math.max(1, Math.ceil(found.length / PER_PAGE)),
    page = Math.min(f.page, pages),
    days = allDays(books),
    several = books.length > 1,
    refused = alerts.filter((a) => a.rule === "failed-payment");

  if (!all.length)
    return (
      <Page>
        <PageHead title="Transactions" />
        <Panel>
          <Nothing
            icon="list"
            title="No transactions yet"
            action={
              v.role === "lead" && (
                <LinkButton href="/import" icon="upload">
                  Import emails
                </LinkButton>
              )
            }
          >
            Every payment read from a bank alert email is listed here, with a link back to the email.
          </Nothing>
        </Panel>
      </Page>
    );
  return (
    <Page>
      <PageHead
        title="Transactions"
        sub="Every payment read from the bank alert emails, each counted once. Open one to see its email."
        actions={
          found.length > 0 && (
            <Button variant="outline" asChild>
              <a href={addressFor({ ...f, page: 1 }, "/transactions/export")} download>
                Download as CSV
              </a>
            </Button>
          )
        }
      />
      <Panel className="mb-4">
        <div className="grid grid-cols-1 gap-6">
          <FilterBar
            filters={f}
            companies={books.map((b) => ({
              id: b.id,
              name: b.name,
              accounts: b.accounts.map((a) => ({ id: a.id, label: `${bankName(a.bank)} ••${a.last4}` })),
            }))}
          />
          <DayBars
            half={36}
            filters={{ ...f, page: 1 }}
            blocks={blocks(byDay(0, days[0].day, anyDay.toReversed(), days.at(-1)!.day))}
          />
          <div className="grid grid-cols-2 gap-x-6 gap-y-5 border-t pt-5 sm:grid-cols-4" aria-live="polite">
            <Stat
              label={anyFilter(f) ? "Transactions that fit" : "Transactions"}
              value={t.count.toLocaleString("en-US")}
              note={anyFilter(f) ? `out of ${all.length.toLocaleString("en-US")}` : `over ${count(days.length, "day")}`}
            />
            <Stat label="Money in" value={naira(t.moneyIn)} note={count(t.countIn, "payment")} dot="bg-water" />
            <Stat label="Money out" value={naira(t.moneyOut)} note={count(t.countOut, "payment")} dot="bg-buoy" />
            <Stat
              label="Net"
              value={nairaChange(t.net)}
              note={t.net < 0 ? "More went out" : t.net ? "More came in" : "Even"}
            />
          </div>
        </div>
      </Panel>
      <Panel flush>
        {found.length ? (
          <Entries rows={found.slice((page - 1) * PER_PAGE, page * PER_PAGE)} from={several ? "company" : "account"} />
        ) : (
          <Nothing
            icon="search"
            title="Nothing fits these filters"
            action={
              <LinkButton href="/transactions" variant="outline">
                Clear the filters
              </LinkButton>
            }
          >
            Try fewer words, or a wider range of dates.
          </Nothing>
        )}
      </Panel>
      {pages > 1 && (
        <nav className="mt-4 flex flex-wrap items-center justify-between gap-3" aria-label="Pages">
          <span className="num text-muted-foreground">
            {(page - 1) * PER_PAGE + 1} to {Math.min(page * PER_PAGE, found.length)} of {found.length}
          </span>
          <div className="flex gap-2.5">
            {page > 1 && (
              <LinkButton href={addressFor({ ...f, page: page - 1 })} variant="outline" icon="back">
                Newer
              </LinkButton>
            )}
            {page < pages && (
              <LinkButton href={addressFor({ ...f, page: page + 1 })} variant="outline">
                Older
              </LinkButton>
            )}
          </div>
        </nav>
      )}
      {(refused.length > 0 || now.held > 0) && (
        <p className="mt-5 max-w-[75ch] text-muted-foreground">
          Not in this list, because no money is known to have moved:{" "}
          {refused.length > 0 && (
            <Link className="link" href={refused.length === 1 ? `/alerts/${refused[0].id}` : "/alerts"}>
              {count(refused.length, "payment")} the bank refused
            </Link>
          )}
          {refused.length > 0 && now.held > 0 && " and "}
          {now.held > 0 && (
            <Link className="link" href="/held">
              {count(now.held, "email")} waiting for a decision
            </Link>
          )}
          .
        </p>
      )}
    </Page>
  );
}
