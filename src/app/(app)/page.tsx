import Link from "next/link";
import { CompanyTide } from "@/components/company-tide";
import { DayBars } from "@/components/day-bars";
import { Entries } from "@/components/entries";
import { Icon } from "@/components/icons";
import { Card, Empty, Level, LinkButton, PageHead, Stat } from "@/components/ui";
import { blocks } from "@/lib/chart";
import { groupAlerts, RULE_ICONS } from "@/lib/groups";
import { totals, type Day } from "@/lib/ledger";
import { count, naira, nairaChange } from "@/lib/money";
import { momentShort } from "@/lib/time";
import { requireViewer } from "@/server/auth";
import { cashOf, latest, myAlerts, myBooks, waiting } from "@/server/view";

export const metadata = { title: "Overview" };

export default async function Overview() {
  const v = await requireViewer("/"),
    [books, alerts, now] = await Promise.all([myBooks(v), myAlerts(v), waiting(v)]),
    entries = books
      .flatMap((b) => b.entries.map((e) => ({ ...e, company: b.name })))
      .sort((a, b) => b.at.getTime() - a.at.getTime()),
    t = totals(entries),
    upTo = latest(books),
    groups = groupAlerts(alerts.filter((a) => a.status !== "resolved")),
    nameOf = (id: string) => books.find((b) => b.id === id)?.name.split(" ")[0] ?? "";

  if (!entries.length)
    return (
      <>
        <PageHead
          title="Nothing imported yet"
          sub={`${v.institution}, ${count(books.length, "company", "companies")} set up`}
        />
        <Card>
          <Empty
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
            Choose the mailbox file or the table of raw emails. Balances, alerts and history appear here as soon as they
            are read.
          </Empty>
        </Card>
        <div className="mt-4 grid gap-4">
          {books.map((b) => (
            <CompanyTide key={b.id} b={b} />
          ))}
        </div>
      </>
    );

  // Every company's days added together, so the bars show the whole portfolio.
  const days = new Map<string, Day>();
  for (const b of books)
    for (const d of b.days) {
      const had = days.get(d.day);
      days.set(
        d.day,
        had
          ? {
              ...had,
              moneyIn: had.moneyIn + d.moneyIn,
              moneyOut: had.moneyOut + d.moneyOut,
              count: had.count + d.count,
            }
          : d,
      );
    }
  const all = [...days.values()].sort((a, b) => (a.day < b.day ? -1 : 1));

  return (
    <>
      <PageHead
        title={
          <>
            <span className="num">{naira(books.reduce((a, b) => a + cashOf(b), 0))}</span>{" "}
            {books.length > 1 ? `across ${books.length} companies` : `at ${books[0].name}`}
          </>
        }
        sub={`Our estimate from ${count(t.count, "transaction")}, up to ${upTo ? momentShort(upTo) : ""}.`}
      />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_350px]">
        <div className="grid min-w-0 gap-4">
          {books.map((b) => (
            <CompanyTide key={b.id} b={b} />
          ))}
          <Card title="Money in and out, day by day" note="Choose a day to see its transactions.">
            <div className="mb-6 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
              <Stat
                label="Money in"
                value={naira(t.moneyIn)}
                note={count(t.countIn, "payment")}
                dot="var(--color-water)"
              />
              <Stat
                label="Money out"
                value={naira(t.moneyOut)}
                note={count(t.countOut, "payment")}
                dot="var(--color-buoy)"
              />
              <Stat label="Net" value={nairaChange(t.net)} note={t.net < 0 ? "More went out" : "More came in"} />
              <Stat
                label="Transactions"
                value={t.count.toLocaleString("en-US")}
                note={`over ${count(all.length, "day")}`}
              />
            </div>
            <DayBars blocks={blocks(all)} />
          </Card>
        </div>
        <aside className="grid gap-4">
          <Card title="Needs your attention" flush>
            <ul className="rows">
              {now.held > 0 && (
                <li className="opens flex items-start gap-3 px-5 py-3">
                  <Icon name="mail" size={18} className="mt-0.5 text-soft" />
                  <Link href="/held" className="cover min-w-0 flex-1">
                    <span className="block font-[600]">{count(now.held, "email")} waiting for a decision</span>
                    <span className="meta">Not counted in any figure until you decide</span>
                  </Link>
                </li>
              )}
              {groups.slice(0, 8).map((g) => (
                <li key={g.key} className="opens flex items-start gap-3 px-5 py-3">
                  <Icon name={RULE_ICONS[g.rule] ?? "alert"} size={18} className="mt-0.5 text-soft" />
                  <Link
                    href={
                      g.alerts.length === 1 ? `/alerts/${g.alerts[0].id}` : `/alerts?company=${g.companyId}#${g.rule}`
                    }
                    className="cover min-w-0 flex-1"
                  >
                    <span className="block font-[600]">{g.title}</span>
                    <span className="meta">
                      {nameOf(g.companyId)}, {momentShort(g.newest)}
                    </span>
                  </Link>
                  <Level of={g.severity} />
                </li>
              ))}
              {!groups.length && !now.held && (
                <li>
                  <Empty icon="check" title="Nothing needs you right now">
                    New alerts and doubtful emails show up here.
                  </Empty>
                </li>
              )}
            </ul>
            {alerts.length > 0 && (
              <div className="border-t border-line px-5 py-3">
                <Link href="/alerts" className="link">
                  All {count(alerts.length, "alert")}
                </Link>
              </div>
            )}
          </Card>
        </aside>
      </div>
      <Card
        className="mt-4"
        title="Latest transactions"
        flush
        action={
          <Link href="/transactions" className="link">
            All {t.count}
          </Link>
        }
      >
        <Entries rows={entries.slice(0, 8)} floorOf={(r) => books.find((b) => b.name === r.company)!.limits.floor} />
      </Card>
    </>
  );
}
