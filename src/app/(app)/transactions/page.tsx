import Link from "@/components/link";
import { Entries } from "@/components/entries";
import { FilterBar } from "@/components/filter-bar";
import { Page } from "@/components/page";
import { LinkButton, Nothing, PageHead, Panel } from "@/components/parts";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/icons";
import { addressFor, anyFilter } from "@/lib/address";
import { bankName } from "@/lib/banks";
import { filtersOf, fits, type Query } from "@/lib/filters";
import { totals } from "@/lib/ledger";
import { count, naira, nairaChange } from "@/lib/money";
import { requireViewer } from "@/server/auth";
import { myAlerts, myBooks, register, waiting } from "@/server/view";

export const metadata = { title: "Transactions" };
const PER_PAGE = 50;

export default async function Transactions({ searchParams }: { searchParams: Promise<Query> }) {
  const f = filtersOf(await searchParams),
    v = await requireViewer(addressFor(f)),
    [books, alerts, now] = await Promise.all([myBooks(v), myAlerts(v), waiting(v)]),
    all = register(books),
    found = all.filter((e) => fits(f, e.companyId, e)),
    t = totals(found),
    pages = Math.max(1, Math.ceil(found.length / PER_PAGE)),
    page = Math.min(f.page, pages),
    failed = alerts.filter((a) => a.rule === "failed-payment");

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
                  Import notifications
                </LinkButton>
              )
            }
          >
            Every payment read from a bank notification is listed here, with a link back to the original.
          </Nothing>
        </Panel>
      </Page>
    );
  const figures: [string, string][] = [
    ["Total inflows", naira(t.moneyIn)],
    ["Total outflows", naira(t.moneyOut)],
    ["Net cash flow", nairaChange(t.net)],
  ];
  return (
    <Page>
      <PageHead
        title="Transactions"
        sub="Every payment read from the bank’s notifications, counted once. Open one to see the original."
        actions={
          found.length > 0 && (
            <>
              <Button asChild>
                <a href={addressFor({ ...f, page: 1 }, "/transactions/excel")} download>
                  <Icon name="download" />
                  Export to Excel
                </a>
              </Button>
              <Button variant="outline" asChild>
                <a href={addressFor({ ...f, page: 1 }, "/transactions/export")} download>
                  Export as CSV
                </a>
              </Button>
            </>
          )
        }
      />
      <Panel flush>
        <div className="px-5 py-4 max-sm:px-4">
          <FilterBar
            filters={f}
            companies={books.map((b) => ({
              id: b.id,
              name: b.name,
              accounts: b.accounts.map((a) => ({ id: a.id, label: `${bankName(a.bank)} ••${a.last4}` })),
            }))}
          />
        </div>
        <div
          className="num flex flex-wrap items-baseline gap-x-6 gap-y-1 border-t bg-muted px-5 py-2.5 max-sm:px-4"
          aria-live="polite"
        >
          <span className="font-semibold">
            {anyFilter(f)
              ? `${t.count.toLocaleString("en-US")} of ${count(all.length, "transaction")}`
              : count(t.count, "transaction")}
          </span>
          {figures.map(([label, value]) => (
            <span key={label}>
              <span className="text-muted-foreground">{label}</span> <span className="font-semibold">{value}</span>
            </span>
          ))}
        </div>
        <div className="border-t">
          {found.length ? (
            <Entries rows={found.slice((page - 1) * PER_PAGE, page * PER_PAGE)} from="company" />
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
        </div>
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
      {(failed.length > 0 || now.held > 0) && (
        <p className="mt-5 max-w-[75ch] text-muted-foreground">
          Not in this list, because no money is known to have moved:{" "}
          {failed.length > 0 && (
            <Link className="link" href={failed.length === 1 ? `/alerts/${failed[0].id}` : "/alerts"}>
              {count(failed.length, "failed payment")}
            </Link>
          )}
          {failed.length > 0 && now.held > 0 && " and "}
          {now.held > 0 && (
            <Link className="link" href="/held">
              {count(now.held, "notification")} to review
            </Link>
          )}
          .
        </p>
      )}
    </Page>
  );
}
