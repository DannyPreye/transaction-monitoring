import Link from "@/components/link";
import { Page } from "@/components/page";
import { BackLink, LinkButton, Money, PageHead, Panel } from "@/components/parts";
import type { Query } from "@/lib/filters";
import { count } from "@/lib/money";
import { BECAME, ENTRY, RESULTS, type Became } from "@/lib/results";
import { moment } from "@/lib/time";
import { requireLead } from "@/server/auth";
import { importWith, orMissing } from "@/server/records";

export const metadata = { title: "Import result" };
const PER_PAGE = 100;

/** Shapes as well as colours, so the squares can be told apart without seeing colour. */
const Square = ({ of, big }: { of: Became; big?: boolean }) => (
  <i className={`block rounded-[2px] ${big ? "size-4" : "size-3.5"} ${RESULTS[of].square}`} />
);

export default async function ImportResult({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Query>;
}) {
  const [{ id }, q] = await Promise.all([params, searchParams]),
    v = await requireLead(`/import/${id}`),
    file = await orMissing(importWith(v, id)),
    what = ENTRY[file.format],
    counts = Object.fromEntries(BECAME.map((r) => [r, file.lines.filter((l) => l.result === r).length])) as Record<
      Became,
      number
    >,
    show = BECAME.find((r) => r === q.show && counts[r]) ?? null,
    list = show ? file.lines.filter((l) => l.result === show) : file.lines,
    page = Math.min(Math.max(1, Math.trunc(Number(q.page)) || 1), Math.max(1, Math.ceil(list.length / PER_PAGE))),
    rows = list.slice((page - 1) * PER_PAGE, page * PER_PAGE),
    copies = counts.copy + counts.repeat,
    to = (l: (typeof list)[number]) =>
      l.transactionId ? `/transactions/${l.transactionId}` : l.emailId ? `/emails/${l.emailId}` : null,
    at = (p: number) => `/import/${id}?${new URLSearchParams({ ...(show ? { show } : {}), page: String(p) })}`;
  return (
    <Page>
      <BackLink href="/import" label="Import notifications" />
      <PageHead
        title={
          counts.posted
            ? `${count(counts.posted, "new transaction")} from ${count(file.lines.length, what)}`
            : copies === file.lines.length
              ? `Nothing new: every ${what} was already here`
              : `No new transactions from ${count(file.lines.length, what)}`
        }
        sub={`${file.fileName}, ${moment(file.importedAt)}${file.by ? `, ${file.by}` : file.format === "mailbox" ? ", came in by itself" : ""}`}
        actions={
          <>
            {counts.held > 0 && (
              <LinkButton href="/held" icon="mail">
                Review {count(counts.held, "notification")}
              </LinkButton>
            )}
            <LinkButton href="/" variant={counts.held ? "outline" : "default"} icon="dashboard">
              Open the dashboard
            </LinkButton>
          </>
        }
      />
      <Panel
        title={`What became of each ${what}`}
        note={`One square for each ${what}, in the order they ${file.format === "mailbox" ? "came in" : "are in the file"}`}
      >
        <div className="tray flex flex-wrap gap-[3px]">
          {file.lines.slice(0, 2000).map((l, i) => {
            const href = to(l),
              label = `${what[0].toUpperCase()}${what.slice(1)} ${l.position}: ${RESULTS[l.result].one}${l.reference ? `, ${l.reference}` : ""}`,
              dim = show && l.result !== show ? "opacity-20" : "";
            return href ? (
              <Link
                key={l.position}
                href={href}
                title={label}
                aria-label={label}
                tabIndex={-1}
                className={`transition-opacity hover:scale-140 ${dim}`}
                style={{ "--i": Math.min(i, 400) } as React.CSSProperties}
              >
                <Square of={l.result} />
              </Link>
            ) : (
              <span key={l.position} title={label} className={dim}>
                <Square of={l.result} />
              </span>
            );
          })}
        </div>
        <ul className="mt-6 flex flex-wrap gap-2.5" aria-label="Show only">
          {BECAME.filter((r) => counts[r]).map((r) => (
            <li key={r}>
              <Link
                href={show === r ? `/import/${id}` : `/import/${id}?show=${r}`}
                scroll={false}
                aria-current={show === r || undefined}
                className="flex min-h-10 items-center gap-2.5 rounded-lg border border-line-strong bg-card px-3 hover:border-water aria-[current]:border-foreground aria-[current]:bg-accent"
              >
                <Square of={r} big />
                <span className="fig text-lg">{counts[r]}</span>
                <span>{RESULTS[r][counts[r] === 1 ? "one" : "many"]}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel className="mt-4" flush title={show ? RESULTS[show].many : `Every ${what}`}>
        <ul className="rows">
          {rows.map((l) => {
            const href = to(l);
            return (
              <li
                key={l.position}
                className="relative grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-3 px-5 py-3 hover:bg-muted sm:grid-cols-[3rem_minmax(0,1fr)_auto]"
              >
                <span className="num pt-px text-meta text-muted-foreground">{l.position}</span>
                <div className="min-w-0">
                  {href ? (
                    <Link href={href} className="cover font-semibold [overflow-wrap:anywhere]">
                      {l.subject || "No subject"}
                    </Link>
                  ) : (
                    <span className="font-semibold">
                      {l.result === "unreadable" ? "This entry is not a transaction" : "No longer here"}
                    </span>
                  )}
                  <p className="text-meta text-muted-foreground [overflow-wrap:anywhere]">
                    {l.waited && l.result !== "held" && "It waited for review at first. "}
                    {l.why ?? l.sender}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 max-sm:col-start-2 max-sm:mt-1 sm:justify-end">
                  {l.reference && l.kind && l.amount !== null && (
                    <span className="num text-meta">
                      <span className="code">{l.reference}</span>{" "}
                      {l.result === "posted" && <Money kind={l.kind} amount={l.amount} />}
                    </span>
                  )}
                  <span className="flex items-center gap-1.5 text-meta">
                    <Square of={l.result} />
                    {RESULTS[l.result].one}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      </Panel>
      {list.length > PER_PAGE && (
        <nav className="mt-4 flex items-center justify-between gap-3" aria-label="Pages">
          <span className="num text-muted-foreground">
            {(page - 1) * PER_PAGE + 1} to {Math.min(page * PER_PAGE, list.length)} of {list.length}
          </span>
          <div className="flex gap-2.5">
            {page > 1 && (
              <LinkButton href={at(page - 1)} variant="outline" icon="back">
                Before
              </LinkButton>
            )}
            {page * PER_PAGE < list.length && (
              <LinkButton href={at(page + 1)} variant="outline">
                Next
              </LinkButton>
            )}
          </div>
        </nav>
      )}
    </Page>
  );
}
