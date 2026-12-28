import Link from "@/components/link";
import { ResolveForm } from "@/components/alert-status";
import { Icon } from "@/components/icons";
import { Page } from "@/components/page";
import { Level, LinkTabs, Nothing, PageHead, Panel } from "@/components/parts";
import { SidePanel } from "@/components/side-panel";
import { groupAlerts, RULE_ICONS, type Group } from "@/lib/groups";
import type { Query } from "@/lib/filters";
import { count } from "@/lib/money";
import { ruleById, RULES } from "@/lib/rules";
import { whenShort } from "@/lib/time";
import { STATUS } from "@/lib/words";
import { requireViewer } from "@/server/auth";
import { myAlerts, myBooks, type AlertRow } from "@/server/view";

export const metadata = { title: "Risk alerts" };
const VIEWS = { waiting: "Outstanding", resolved: "Resolved", all: "All" };
type View = keyof typeof VIEWS;

const Row = ({
  a,
  alone,
}: {
  a: AlertRow;
  /** The only one of its kind, so its title is already above it. */ alone?: boolean;
}) => (
  <li className="relative grid gap-x-4 gap-y-1 px-5 py-3 hover:bg-muted sm:grid-cols-[150px_minmax(0,1fr)_auto]">
    <span className="num text-meta text-muted-foreground sm:pt-0.5">{whenShort(a.startedAt, a.endedAt)}</span>
    <div className="min-w-0">
      <Link href={`/alerts/${a.id}`} className={`cover ${alone ? "" : "font-semibold"}`}>
        {alone ? a.why : a.title}
      </Link>
      {!alone && <p className="mt-0.5 max-w-[80ch] text-meta text-muted-foreground">{a.why}</p>}
    </div>
    <span
      className={`inline-flex items-center gap-1 self-start text-meta font-medium ${a.status === "resolved" ? "text-good" : "text-muted-foreground"}`}
    >
      {a.status !== "open" && <Icon name={a.status === "resolved" ? "check" : "eye"} size={15} />}
      {a.status !== "open" && STATUS[a.status]}
    </span>
  </li>
);

function Kind({ g, id, about, lead }: { g: Group<AlertRow>; id: string; about: string; lead: boolean }) {
  const open = g.alerts.filter((a) => a.status !== "resolved"),
    first = g.alerts.slice(0, 3),
    rest = g.alerts.slice(3);
  return (
    <Panel
      id={id}
      flush
      className="scroll-mt-20"
      title={
        <span className="flex items-start gap-3">
          <Icon name={RULE_ICONS[g.rule] ?? "alert"} size={20} className="mt-0.5 text-muted-foreground" />
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {ruleById(g.rule)?.name ?? g.title}
            <Level of={g.severity} />
          </span>
        </span>
      }
      note={
        <span className="block pl-8">
          <span className="font-medium text-foreground">{g.title}.</span> Raised when: {about}{" "}
          {lead && g.rule !== "failed-payment" && g.rule !== "bank-gap" && (
            <Link href={`/settings?company=${g.companyId}`} className="link">
              Change the threshold
            </Link>
          )}
        </span>
      }
      action={
        open.length > 1 && (
          <SidePanel
            label={`Resolve all ${open.length}`}
            variant="outline"
            size="sm"
            title={`Resolve ${count(open.length, "alert")} at once`}
            intro="They share one cause, so one observation can cover all of them. Each keeps a copy of it."
          >
            <ResolveForm ids={open.map((a) => a.id)} submit={`Resolve all ${open.length}`} />
          </SidePanel>
        )
      }
    >
      <ul className="rows">
        {first.map((a) => (
          <Row key={a.id} a={a} alone={g.alerts.length === 1} />
        ))}
      </ul>
      {rest.length > 0 && (
        <details className="border-t">
          <summary className="link px-5 py-3 marker:content-none">Show {rest.length} more</summary>
          <ul className="rows border-t">
            {rest.map((a) => (
              <Row key={a.id} a={a} />
            ))}
          </ul>
        </details>
      )}
    </Panel>
  );
}

export default async function Alerts({ searchParams }: { searchParams: Promise<Query> }) {
  const q = await searchParams,
    v = await requireViewer("/alerts"),
    [all, books] = await Promise.all([myAlerts(v), myBooks(v)]),
    show: View = q.show === "resolved" || q.show === "all" ? q.show : "waiting",
    only = books.find((b) => b.id === q.company),
    mine = only ? all.filter((a) => a.companyId === only.id) : all,
    fits = (view: View) => mine.filter((a) => view === "all" || (a.status === "resolved") === (view === "resolved")),
    list = fits(show),
    to = (next: { show?: View; company?: string | null }) => {
      const p = new URLSearchParams(),
        view = next.show ?? show,
        company = next.company === undefined ? only?.id : next.company;
      if (company) p.set("company", company);
      if (view !== "waiting") p.set("show", view);
      return `/alerts${p.size ? `?${p}` : ""}`;
    };
  return (
    <Page>
      <PageHead
        title="Risk alerts"
        sub="Raised by fixed rules from the recorded figures. Open one to see what triggered it, record what you find, and resolve it."
        actions={
          <>
            {books.length > 1 && (
              <LinkTabs
                label="Company"
                items={[
                  { href: to({ company: null }), label: "All companies", on: !only },
                  ...books.map((b) => ({ href: to({ company: b.id }), label: b.name, on: only === b })),
                ]}
              />
            )}
            <LinkTabs
              label="Status"
              items={(Object.keys(VIEWS) as View[]).map((x) => ({
                href: to({ show: x }),
                label: VIEWS[x],
                count: fits(x).length,
                on: x === show,
              }))}
            />
          </>
        }
      />
      {!list.length && (
        <Panel>
          <Nothing icon="check" title={show === "resolved" ? "Nothing resolved yet" : "No outstanding alerts"}>
            {show === "resolved"
              ? "Alerts you resolve are kept here with what was found."
              : "New alerts appear as soon as an import shows something worth a look."}
          </Nothing>
        </Panel>
      )}
      <div className="grid gap-9">
        {books
          .filter((b) => list.some((a) => a.companyId === b.id))
          .map((b) => (
            <section key={b.id} aria-label={b.name}>
              {!only && books.length > 1 && <h2 className="mb-3 text-xl">{b.name}</h2>}
              <div className="grid grid-cols-1 gap-4">
                {groupAlerts(list.filter((a) => a.companyId === b.id)).map((g) => (
                  <Kind
                    key={g.key}
                    g={g}
                    id={only || books.length === 1 ? g.rule : g.key}
                    about={ruleById(g.rule)?.about(b.limits) ?? ""}
                    lead={v.role === "lead"}
                  />
                ))}
              </div>
            </section>
          ))}
      </div>
      {books[0] && (
        <details className="mt-8">
          <summary className="link w-fit">Every risk the app watches for</summary>
          <dl className="mt-3 grid gap-x-10 gap-y-3 sm:grid-cols-2">
            {RULES.map((r) => (
              <div key={r.id} className="flex items-start gap-3">
                <Icon name={RULE_ICONS[r.id] ?? "alert"} className="mt-0.5 text-muted-foreground" />
                <div>
                  <dt className="font-semibold">{r.name}</dt>
                  <dd className="text-meta text-muted-foreground">{r.about((only ?? books[0]).limits)}</dd>
                </div>
              </div>
            ))}
          </dl>
          {books.length > 1 && !only && (
            <p className="mt-3 text-meta text-muted-foreground">
              Shown with {books[0].name}’s thresholds. Each company has its own.
            </p>
          )}
        </details>
      )}
    </Page>
  );
}
