import Link from "next/link";
import { AlertStatus } from "@/components/alert-status";
import { Arrivals } from "@/components/arrivals";
import { Entries } from "@/components/entries";
import { Icon } from "@/components/icons";
import { NoteForm, NoteList } from "@/components/notes";
import { Page } from "@/components/page";
import { BackLink, Level, LinkButton, Panel } from "@/components/parts";
import { SourceEmail } from "@/components/source-email";
import { Key, Waterline } from "@/components/waterline";
import { RULE_ICONS } from "@/lib/groups";
import { count } from "@/lib/money";
import { ruleById } from "@/lib/rules";
import { dayOf, moment, whenShort } from "@/lib/time";
import { traceOf } from "@/lib/trace";
import { shortName } from "@/lib/words";
import { requireViewer } from "@/server/auth";
import { alertWith, notesFor, orMissing } from "@/server/records";
import { chartOf } from "@/server/view";

export const metadata = { title: "Alert" };
const MOST = 40;

export default async function AlertPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params,
    v = await requireViewer(`/alerts/${id}`),
    [x, notes] = await Promise.all([orMissing(alertWith(v, id)), notesFor(v, { alertId: id })]),
    { alert: a, book: b, entries, refused } = x,
    rule = ruleById(a.rule),
    chart = chartOf(b),
    when = whenShort(a.startedAt, a.endedAt),
    trace = refused && traceOf({ from: refused.source.sender, html: refused.source.html, body: refused.source.body });
  return (
    <Page>
      <BackLink
        href={x.like > 1 ? `/alerts?company=${b.id}${a.status === "resolved" ? "&show=all" : ""}#${a.rule}` : "/alerts"}
        label="Alerts"
      />
      <header className="mb-6 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="min-w-0">
          <div className="mb-2 flex items-center gap-2.5 text-muted-foreground">
            <Icon name={RULE_ICONS[a.rule] ?? "alert"} size={20} />
            <span className="font-medium">{rule?.name}</span>
            <Level of={a.severity} />
          </div>
          <h1>{a.title}</h1>
          <p className="mt-2 text-base">
            <Link href={`/companies/${b.id}`} className="link">
              {b.name}
            </Link>
            , <span className="num">{when}</span>
            {a.ongoing && <span className="font-semibold text-risk">, still going on</span>}
            {a.withdrawnAt && ", no longer applies"}
          </p>
        </div>
        {x.like > 1 && (
          <nav className="flex items-center gap-2.5" aria-label={`${count(x.like, "alert")} of this kind`}>
            {x.newer && (
              <LinkButton href={`/alerts/${x.newer}`} variant="outline" icon="back">
                Newer
              </LinkButton>
            )}
            {x.older && (
              <LinkButton href={`/alerts/${x.older}`} variant="outline">
                Older
                <Icon name="next" />
              </LinkButton>
            )}
          </nav>
        )}
      </header>
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_370px]">
        <div className="grid grid-cols-1 min-w-0 gap-4">
          <Panel title="What happened">
            <p className="max-w-[72ch] text-base">{a.why}</p>
            <dl className="mt-5 flex flex-wrap gap-x-10 gap-y-4">
              {a.facts.map((f) => (
                <div key={f.label}>
                  <dt className="text-meta text-muted-foreground">{f.label}</dt>
                  <dd className="fig mt-1.5 text-xl">{f.value}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-7">
              <Waterline {...chart} lit={entries.map((e) => e.id)} height={210} />
              <div className="mt-3 pl-[60px]">
                <Key floor={b.limits.floor > 0} flags={chart.flags} />
              </div>
            </div>
          </Panel>
          {refused && trace && (
            <SourceEmail
              title="What the bank said"
              read={[
                { label: "Company", value: b.name, field: "account" },
                ...a.facts.slice(0, 1).map((f) => ({ label: f.label, value: f.value, field: "amount" as const })),
                { label: "When", value: moment(a.startedAt), field: "time" },
                { label: "Why it was refused", value: refused.why, field: "status" },
              ]}
              text={trace.text}
              marks={trace.marks}
              head={{
                from: refused.source.sender,
                to: refused.source.recipient,
                subject: refused.source.subject,
                sent: refused.source.sentAt && moment(refused.source.sentAt),
              }}
            >
              <Arrivals of={refused.source} linked={v.role === "lead"} />
            </SourceEmail>
          )}
          {entries.length > 0 && (
            <Panel
              title={
                entries.length === 1 ? "The transaction behind it" : `The ${entries.length} transactions behind it`
              }
              flush
            >
              <Entries
                rows={entries
                  .slice(-MOST)
                  .toReversed()
                  .map((e) => ({ ...e, floor: b.limits.floor }))}
              />
              {entries.length > MOST && (
                <p className="border-t px-5 py-3 text-meta text-muted-foreground">
                  The newest {MOST} are shown.{" "}
                  <Link
                    className="link"
                    href={`/transactions?company=${b.id}&from=${dayOf(a.startedAt)}&to=${dayOf(a.endedAt)}`}
                  >
                    See every transaction from those days
                  </Link>
                </p>
              )}
            </Panel>
          )}
        </div>
        <aside className="grid grid-cols-1 gap-4 max-xl:row-start-1">
          <Panel title="Where it stands">
            <AlertStatus key={a.status} id={a.id} status={a.status} />
            <LinkButton
              href={`/ask?q=${encodeURIComponent(`Explain the alert “${a.title}” at ${shortName(b.name)}, ${when}. What led to it?`)}`}
              variant="ai"
              icon="compass"
              className="mt-4 w-full"
            >
              Ask what led to it
            </LinkButton>
          </Panel>
          <Panel title="Why the app raised it">
            <p>
              A fixed rule: <span className="font-medium">{rule?.about(b.limits)}</span>
              {x.like > 1 && ` It was raised ${x.like} times for this company.`}
            </p>
            {v.role === "lead" && a.rule !== "failed-payment" && a.rule !== "bank-gap" && (
              <Link href={`/settings?company=${b.id}`} className="link mt-3 inline-block">
                Change the limit
              </Link>
            )}
          </Panel>
          <Panel title="Notes and actions">
            <NoteForm on={{ alertId: a.id }} />
            <div className="mt-5 border-t pt-4">
              <NoteList notes={notes} today={dayOf(new Date())} onAlert />
            </div>
          </Panel>
        </aside>
      </div>
    </Page>
  );
}
