import Link from "./link";
import { bankName } from "@/lib/banks";
import { bankCheck } from "@/lib/ledger";
import { count, naira, type Kobo } from "@/lib/money";
import { dayShort, momentShort } from "@/lib/time";
import { cashNow } from "@/lib/words";
import type { CompanyBooks } from "@/server/books";
import type { AlertRow } from "@/server/view";
import { Gauge } from "./gauge";
import { Icon } from "./icons";
import { LinkButton, Panel, TIGHT } from "./parts";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

type Account = CompanyBooks["accounts"][number];
const estimateOf = (b: CompanyBooks, a: Account): Kobo =>
  b.entries.findLast((e) => e.accountId === a.id)?.estimate ?? a.opening;
const label = (a: Account) => `${bankName(a.bank)} ••${a.last4}`;

/** A short verdict with a sign as well as a colour. */
const Verdict = ({ good, children }: { good: boolean; children: React.ReactNode }) => (
  <span
    className={`flex items-start justify-end gap-1 text-meta font-medium tabular-nums @5xl:whitespace-nowrap ${good ? "text-good" : "text-risk"}`}
  >
    <Icon name={good ? "check" : "alert"} size={15} className="mt-[3px]" />
    {children}
  </span>
);

/** The newest balance the bank itself gave, and whether our estimate at that moment was the same. */
function Reported({ b, a }: { b: CompanyBooks; a: Account }) {
  const { latest, since } = bankCheck(b.entries.filter((e) => e.accountId === a.id));
  if (!latest) return <span className="text-muted-foreground">Not reported yet</span>;
  return (
    <>
      <span className="num font-semibold">{naira(latest.reported)}</span>
      <Verdict good={!latest.gap}>
        {latest.gap
          ? `${naira(Math.abs(latest.gap))} ${latest.gap > 0 ? "more" : "less"} than estimated`
          : "Matches the estimate"}
      </Verdict>
      <span className="num block text-meta text-muted-foreground">
        {momentShort(latest.entry.at)}
        {since > 0 && `, ${since} more since`}
      </span>
    </>
  );
}
const Opening = ({ a }: { a: Account }) => (
  <>
    <span className="num">{naira(a.opening)}</span>
    <span className="num block text-meta whitespace-nowrap text-muted-foreground">start of {dayShort(a.openedOn)}</span>
  </>
);
/** The minimum the lender set, and how far the company is from it. */
const Minimum = ({ b }: { b: CompanyBooks }) => {
  const { floor } = b.limits,
    left = cashNow(b) - floor;
  if (!floor) return <span className="text-muted-foreground">Not set</span>;
  return (
    <>
      <span className="num">{naira(floor)}</span>
      <Verdict good={left >= 0}>
        {naira(Math.abs(left))} {left < 0 ? "below it" : "above it"}
      </Verdict>
    </>
  );
};

/**
 * Every bank account with two balances side by side: the one worked out from the transactions, and the one the bank
 * gave in its emails. They are never mixed.
 */
export function Accounts({
  books,
  alerts,
  title,
  own,
  adds,
}: {
  books: CompanyBooks[];
  alerts: AlertRow[];
  title: string;
  /** On a company's own page, where its name and alerts are there already. */ own?: boolean;
  /** Shows the way to add another company, for someone who may. */ adds?: boolean;
}) {
  const outstanding = (b: CompanyBooks) => alerts.filter((a) => a.companyId === b.id && a.status !== "resolved").length;
  return (
    <Panel
      id="accounts"
      title={title}
      note="Estimated balances are worked out from the transactions. Bank-reported ones are what the bank wrote."
      flush
      under
      action={
        adds && (
          <LinkButton href="/companies/new" icon="plus" variant="outline">
            Add a company
          </LinkButton>
        )
      }
    >
      <div className="@max-5xl:hidden">
        <Table className={TIGHT}>
          <TableHeader>
            <TableRow>
              {!own && <TableHead>Company</TableHead>}
              <TableHead>Bank and account</TableHead>
              {own && <TableHead className="text-right">Opening balance</TableHead>}
              <TableHead className="text-right">Estimated balance</TableHead>
              <TableHead className="text-right">Bank-reported balance</TableHead>
              <TableHead className="text-right">Minimum liquidity threshold</TableHead>
              {!own && <TableHead className="text-right">Outstanding alerts</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {books.map((b) => {
              const [first, ...rest] = b.accounts,
                several = rest.length > 0,
                n = outstanding(b);
              return [
                <TableRow key={b.id} className={several ? "border-b-0" : ""}>
                  {!own && (
                    <TableCell>
                      <span className="flex items-center gap-3">
                        <Gauge total={cashNow(b)} floor={b.limits.floor} size={34} />
                        <Link href={`/companies/${b.id}`} className="link text-base font-semibold">
                          {b.name}
                        </Link>
                      </span>
                    </TableCell>
                  )}
                  <TableCell className="num whitespace-nowrap">
                    {several ? count(b.accounts.length, "account") : first && label(first)}
                  </TableCell>
                  {own && <TableCell className="text-right">{!several && first && <Opening a={first} />}</TableCell>}
                  <TableCell className="fig text-right text-lg">{naira(cashNow(b))}</TableCell>
                  <TableCell className="text-right">
                    {several || !first ? (
                      <span className="text-muted-foreground">By account, below</span>
                    ) : (
                      <Reported b={b} a={first} />
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <Minimum b={b} />
                  </TableCell>
                  {!own && (
                    <TableCell className="num text-right">
                      <Link
                        href={`/alerts?company=${b.id}`}
                        className="link inline-block min-w-6 py-0.5 text-base font-semibold"
                        aria-label={`${count(n, "outstanding risk alert")} at ${b.name}`}
                      >
                        {n}
                      </Link>
                    </TableCell>
                  )}
                </TableRow>,
                ...(several ? b.accounts : []).map((a) => (
                  <TableRow key={a.id}>
                    {!own && <TableCell />}
                    <TableCell className="num whitespace-nowrap">{label(a)}</TableCell>
                    {own && (
                      <TableCell className="text-right">
                        <Opening a={a} />
                      </TableCell>
                    )}
                    <TableCell className="num text-right">{naira(estimateOf(b, a))}</TableCell>
                    <TableCell className="text-right">
                      <Reported b={b} a={a} />
                    </TableCell>
                    <TableCell colSpan={own ? 1 : 2} />
                  </TableRow>
                )),
              ];
            })}
          </TableBody>
        </Table>
      </div>
      <ul className={`rows @5xl:hidden ${books.length > 1 ? "@2xl:grid @2xl:grid-cols-2" : ""}`}>
        {books.map((b) => (
          <li key={b.id} className="px-5 py-4 max-sm:px-4">
            {!own && (
              <div className="mb-3 flex items-center gap-3">
                <Gauge total={cashNow(b)} floor={b.limits.floor} size={34} />
                <div className="min-w-0 flex-1">
                  <Link href={`/companies/${b.id}`} className="link inline-block py-1 text-base font-semibold">
                    {b.name}
                  </Link>
                  <div className="text-meta">
                    <Link href={`/alerts?company=${b.id}`} className="link inline-block py-1">
                      {count(outstanding(b), "outstanding alert")}
                    </Link>
                  </div>
                </div>
              </div>
            )}
            <dl className="grid grid-cols-[minmax(min-content,1fr)_auto] gap-x-3 gap-y-2.5">
              {b.accounts.map((a) => (
                <div key={a.id} className="contents">
                  <dt className="text-muted-foreground">
                    Estimated balance
                    <span className="block text-meta">{label(a)}</span>
                  </dt>
                  <dd className="fig text-right text-lg">{naira(estimateOf(b, a))}</dd>
                  <dt className="text-muted-foreground">Bank-reported balance</dt>
                  <dd className="text-right">
                    <Reported b={b} a={a} />
                  </dd>
                  {own && (
                    <>
                      <dt className="text-muted-foreground">Opening balance</dt>
                      <dd className="text-right">
                        <Opening a={a} />
                      </dd>
                    </>
                  )}
                </div>
              ))}
              <dt className="text-muted-foreground">Minimum liquidity threshold</dt>
              <dd className="text-right">
                <Minimum b={b} />
              </dd>
            </dl>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
