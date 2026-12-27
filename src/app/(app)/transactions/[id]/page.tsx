import Link from "@/components/link";
import { Arrivals } from "@/components/arrivals";
import { Counterparty, Kind } from "@/components/entries";
import { Icon } from "@/components/icons";
import { Page } from "@/components/page";
import { BackLink, Level, LinkButton, Money, Panel } from "@/components/parts";
import { SourceEmail } from "@/components/source-email";
import { Waterline } from "@/components/waterline";
import { bankName } from "@/lib/banks";
import { isStandIn } from "@/lib/banks/stand-in";
import { categoryOf } from "@/lib/category";
import { RULE_ICONS } from "@/lib/groups";
import { naira } from "@/lib/money";
import { who } from "@/lib/rules";
import { dayOf, moment } from "@/lib/time";
import { traceOf } from "@/lib/trace";
import { shortName } from "@/lib/words";
import { requireViewer } from "@/server/auth";
import { orMissing, transactionFor } from "@/server/records";
import { chartOf } from "@/server/view";

export const metadata = { title: "Transaction" };

type Other = { id: string; subject: string; sender: string; sentAt: Date | null };
const Emails = ({ title, list, linked }: { title: string; list: Other[]; linked: boolean }) => (
  <details>
    <summary className="link w-fit">{title}</summary>
    <ul className="mt-1.5 grid gap-1">
      {list.map((o) => (
        <li key={o.id} className="[overflow-wrap:anywhere]">
          “{o.subject}” from {o.sender}
          {o.sentAt && `, ${moment(o.sentAt)}`}
          {linked && (
            <>
              {" "}
              <Link className="link" href={`/emails/${o.id}`}>
                Read it
              </Link>
            </>
          )}
        </li>
      ))}
    </ul>
  </details>
);

export default async function Transaction({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params,
    v = await requireViewer(`/transactions/${id}`),
    t = await orMissing(transactionFor(v, id)),
    { entry: e, book: b, source } = t,
    account = b.accounts.find((a) => a.id === e.accountId)!,
    several = b.accounts.length > 1,
    { text, marks } = traceOf(source),
    under = e.total < b.limits.floor;
  return (
    <Page>
      <BackLink href="/transactions" label="Transactions" />
      <header className="mb-6 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="min-w-0">
          <h1 className="text-[clamp(2.1rem,1.6rem+2.2vw,3rem)]">
            <Money kind={e.kind} amount={e.amount} big />
          </h1>
          <p className="mt-2.5 text-base">
            <span className="font-semibold">{who(e)}</span>,{" "}
            <Link href={`/companies/${b.id}`} className="link">
              {b.name}
            </Link>
            , <span className="num">{moment(e.at)}</span>
          </p>
        </div>
        <nav className="flex gap-2.5" aria-label="Other transactions">
          {t.before && (
            <LinkButton href={`/transactions/${t.before.id}`} variant="outline" icon="back">
              {t.before.reference}
            </LinkButton>
          )}
          {t.after && (
            <LinkButton href={`/transactions/${t.after.id}`} variant="outline">
              {t.after.reference}
              <Icon name="next" />
            </LinkButton>
          )}
        </nav>
      </header>
      <SourceEmail
        title="Transaction record"
        read={[
          { label: "Portfolio company", value: b.name, field: "account" },
          { label: "Bank and account", value: `${bankName(account.bank)} ••${account.last4}`, field: "account" },
          { label: "Date and time", value: moment(e.at), field: "time" },
          { label: "Amount", value: naira(e.amount), field: "amount" },
          { label: "Type", value: <Kind of={e.kind} />, field: "kind" },
          { label: "Description", value: e.about ?? "Not given", field: "about" },
          { label: "Counterparty", value: <Counterparty of={e} />, field: "about" },
          { label: "Category", value: categoryOf(e).name, field: "about" },
          {
            label: "Reference",
            value: (
              <>
                <span className="code">{e.reference}</span>
                {isStandIn(e.reference) && (
                  <span className="block text-meta font-normal text-muted-foreground">
                    made by the app, because the bank gave none
                  </span>
                )}
              </>
            ),
            field: "reference",
          },
          {
            label: "Bank-reported balance",
            value: e.reported === null ? "Not given" : naira(e.reported),
            field: "balance",
          },
          {
            label: "Estimated balance",
            value: (
              <span className={`inline-flex items-center gap-1.5 ${under ? "text-risk" : ""}`}>
                {naira(e.estimate)}
                {e.reported !== null && (
                  <span className={e.reported === e.estimate ? "text-good" : "text-risk"}>
                    <Icon name={e.reported === e.estimate ? "check" : "alert"} size={16} />
                    <span className="sr-only">
                      {e.reported === e.estimate ? "matches the bank" : "does not match the bank"}
                    </span>
                  </span>
                )}
              </span>
            ),
          },
          ...(several ? [{ label: "All accounts, estimated", value: naira(e.total) }] : []),
        ]}
        text={text}
        marks={marks}
        head={{
          from: source.sender,
          to: source.recipient,
          subject: source.subject,
          sent: source.sentAt && moment(source.sentAt),
          row: source.row !== null,
        }}
      >
        <div className="grid gap-2.5">
          <Arrivals of={source} linked={v.role === "lead"} />
          {source.forwardedBy && <p>Forwarded by {source.forwardedBy}. The bank’s own copy has not arrived.</p>}
          {t.enteredWhy && (
            <p>
              <span className="font-semibold">
                {t.enteredBy ?? "Someone"}{" "}
                {t.chosen ? "chose this notification over one that disagrees with it" : "filled in what was missing"}:
              </span>{" "}
              {t.enteredWhy}
            </p>
          )}
          {t.others.length > 0 && (
            <Emails
              title={`${t.others.length === 1 ? "Another notification says the same" : `${t.others.length} other notifications say the same`}, counted once`}
              list={t.others}
              linked={v.role === "lead"}
            />
          )}
          {t.aside.length > 0 && (
            <Emails
              title={`${t.aside.length === 1 ? "Another notification says" : `${t.aside.length} other notifications say`} something else, and ${t.aside.length === 1 ? "was" : "were"} set aside`}
              list={t.aside}
              linked={v.role === "lead"}
            />
          )}
        </div>
      </SourceEmail>
      <div className={`mt-4 grid items-start gap-4 ${t.alerts.length ? "@5xl:grid-cols-[minmax(0,1fr)_360px]" : ""}`}>
        <Panel
          title={`${shortName(b.name)}’s estimated balance at that moment`}
          note={
            under
              ? `${naira(e.total)}, which is ${naira(b.limits.floor - e.total)} below the minimum`
              : `${naira(e.total)}, which is ${naira(e.total - b.limits.floor)} above the minimum`
          }
          action={
            <Link className="link" href={`/transactions?company=${b.id}&from=${dayOf(e.at)}&to=${dayOf(e.at)}`}>
              That whole day
            </Link>
          }
        >
          <Waterline {...chartOf(b)} lit={[e.id]} height={190} />
        </Panel>
        {t.alerts.length > 0 && (
          <Panel title={t.alerts.length === 1 ? "The risk alert it is part of" : "Risk alerts it is part of"} flush>
            <ul className="rows">
              {t.alerts.map((a) => (
                <li key={a.id} className="relative flex items-start gap-3 px-5 py-3 hover:bg-muted">
                  <Icon name={RULE_ICONS[a.rule] ?? "alert"} className="mt-0.5 text-muted-foreground" />
                  <Link href={`/alerts/${a.id}`} className="cover min-w-0 flex-1 leading-snug font-semibold">
                    {a.title}
                  </Link>
                  {a.status === "resolved" ? (
                    <span className="text-meta text-good">Resolved</span>
                  ) : (
                    <Level of={a.severity} />
                  )}
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </div>
    </Page>
  );
}
