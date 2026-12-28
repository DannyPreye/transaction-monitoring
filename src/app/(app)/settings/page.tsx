import { redirect } from "next/navigation";
import { AiSpending } from "@/components/ai-spending";
import { BankForm, NewBankForm, PortfolioForm } from "@/components/bank-forms";
import { Confirm } from "@/components/confirm";
import { Icon } from "@/components/icons";
import { LimitsForm } from "@/components/limits-form";
import Link from "@/components/link";
import { Page } from "@/components/page";
import { Facts, LinkButton, LinkTabs, Nothing, PageHead, Panel } from "@/components/parts";
import { PersonAccess, PersonForm, type PersonHere } from "@/components/people-forms";
import { SidePanel } from "@/components/side-panel";
import { Badge } from "@/components/ui/badge";
import { getDb } from "@/db";
import { bankName } from "@/lib/banks";
import type { Query } from "@/lib/filters";
import { count, naira } from "@/lib/money";
import { RULES } from "@/lib/rules";
import { dayText, moment } from "@/lib/time";
import { removeWorkspace } from "@/server/actions";
import type { Viewer } from "@/server/access";
import { spending } from "@/server/ai/openrouter";
import { requireViewer } from "@/server/auth";
import { peopleHere } from "@/server/people";
import { activityFor } from "@/server/records";
import { portfolioHere } from "@/server/settings";
import { myBanks, myBooks } from "@/server/view";

export const metadata = { title: "Settings" };

const PARTS = [
  ["thresholds", "Risk thresholds"],
  ["people", "People"],
  ["banks", "Banks"],
  ["portfolio", "Portfolio"],
  ["activity", "Activity"],
] as const;
type Part = (typeof PARTS)[number][0];

/** What raises each company's alerts. Leads can change it, everyone else can read it. */
async function Thresholds({ v, first }: { v: Viewer; first?: string }) {
  const books = await myBooks(v),
    // Coming from one company, its thresholds are first.
    list = [...books].sort((a, b) => Number(b.id === first) - Number(a.id === first));
  if (!list.length)
    return (
      <Panel>
        <Nothing
          icon="sliders"
          title="No companies yet"
          action={
            v.role === "lead" && (
              <LinkButton href="/companies/new" icon="plus">
                Add a company
              </LinkButton>
            )
          }
        >
          Each company has its own thresholds. They are asked for when it is added.
        </Nothing>
      </Panel>
    );
  return (
    <div className="grid grid-cols-1 items-start gap-4 @4xl:grid-cols-2">
      {list.map((b) => (
        <Panel
          key={b.id}
          id={b.id}
          title={b.name}
          note={b.accounts
            .map((a) => `${bankName(a.bank)} ••${a.last4}, opened with ${naira(a.opening)} on ${dayText(a.openedOn)}`)
            .join(". ")}
          action={
            v.role === "lead" && (
              <Link href={`/companies/${b.id}/edit`} className="link">
                Edit the company
              </Link>
            )
          }
        >
          {v.role === "lead" ? (
            <LimitsForm companyId={b.id} limits={b.limits} />
          ) : (
            <Facts items={RULES.map((r) => [r.name, r.about(b.limits)])} />
          )}
        </Panel>
      ))}
    </div>
  );
}

async function People({ v }: { v: Viewer }) {
  if (v.own)
    return (
      <Panel>
        <Nothing icon="person" title="Only you can open this portfolio">
          You made it yourself. Colleagues are added to your organisation’s portfolio, which you can open at the top of
          the menu.
        </Nothing>
      </Panel>
    );
  const [people, books] = await Promise.all([peopleHere(await getDb(), v), myBooks(v)]),
    companies = books.map((b) => ({ id: b.id, name: b.name }));
  return (
    <Panel
      title="People"
      note="Everyone signs in with their own email and password. Nobody can make an account for themselves."
      under
      action={
        <SidePanel
          label="Add a person"
          icon="plus"
          title="Add a person"
          intro="You get a one-time password to give them. They choose their own when they sign in."
        >
          <PersonForm companies={companies} />
        </SidePanel>
      }
      flush
    >
      <ul className="rows">
        {people.map((p) => {
          const you = p.id === v.userId,
            person: PersonHere = { ...p, off: !!p.off };
          return (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4">
              <div className={`min-w-0 ${p.off ? "text-muted-foreground" : ""}`}>
                <div className="flex flex-wrap items-center gap-2 font-semibold">
                  {p.name}
                  {you && <Badge variant="plain">You</Badge>}
                  {p.shared && <Badge variant="plain">Shared login</Badge>}
                  {p.off ? (
                    <Badge variant="high">Access is off</Badge>
                  ) : (
                    p.waiting && <Badge variant="watch">Has not chosen a password yet</Badge>
                  )}
                </div>
                <div className="text-meta text-muted-foreground [overflow-wrap:anywhere]">{p.email}</div>
                <div className="text-meta">
                  {p.role === "lead"
                    ? "Monitoring lead: every company"
                    : `Analyst: ${p.companies.map((c) => c.name).join(", ") || "no companies yet"}`}
                </div>
              </div>
              {p.shared ? (
                <p className="max-w-[36ch] text-meta text-muted-foreground">
                  Several people use this login, so it stays as it is. Add a person to try things with.
                </p>
              ) : (
                <SidePanel label="Edit" icon="edit" variant="outline" aria-label={`Edit ${p.name}`} title={p.name}>
                  <PersonForm person={person} companies={companies} you={you} />
                  <div className="mt-7 border-t pt-6">
                    {you ? (
                      <Link href="/password" className="link inline-flex items-center gap-2 font-semibold">
                        <Icon name="shield" size={17} />
                        Change your password
                      </Link>
                    ) : (
                      <PersonAccess person={person} />
                    )}
                  </div>
                </SidePanel>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

async function Banks({ v }: { v: Viewer }) {
  const [banks, books] = await Promise.all([myBanks(v), myBooks(v)]);
  return (
    <Panel
      title="Banks"
      note="Only emails from these addresses count as a bank’s notifications. An email from anywhere else waits for you."
      under
      action={
        <SidePanel
          label="Add a bank"
          icon="plus"
          title="Add a bank"
          intro="Emails that were waiting for this address are read as soon as it is added."
        >
          <NewBankForm />
        </SidePanel>
      }
      flush
    >
      {banks.length ? (
        <ul className="rows">
          {banks.map((b) => {
            const theirs = books.flatMap((c) =>
              c.accounts.filter((a) => a.bank === b.name).map((a) => `${c.name} ••${a.last4}`),
            );
            return (
              <li key={b.name} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4">
                <div className="min-w-0">
                  <div className="font-semibold">{b.name}</div>
                  <div className="text-meta [overflow-wrap:anywhere]">
                    {b.domains.length ? `Writes from ${b.domains.join(", ")}` : "No address yet, so only statements"}
                    {b.noRefs && ". Never gives a reference"}
                  </div>
                  <div className="text-meta text-muted-foreground [overflow-wrap:anywhere]">
                    {theirs.length ? theirs.join(", ") : "No accounts here"}
                  </div>
                </div>
                <SidePanel label="Edit" icon="edit" variant="outline" aria-label={`Edit ${b.name}`} title={b.name}>
                  <BankForm name={b.name} domains={b.domains} noRefs={b.noRefs} />
                </SidePanel>
              </li>
            );
          })}
        </ul>
      ) : (
        <Nothing icon="bank" title="No banks yet">
          A bank is added with its first account, or when you confirm who sent a notification.
        </Nothing>
      )}
    </Panel>
  );
}

async function Portfolio({ v }: { v: Viewer }) {
  const house = await portfolioHere(await getDb(), v);
  return (
    <div className="grid max-w-2xl grid-cols-1 gap-4">
      <Panel title="This portfolio">
        <PortfolioForm name={house.name} domain={v.own ? null : house.domain} />
      </Panel>
      {v.own && (
        <Panel
          title="Delete this portfolio"
          note={`Removes “${house.name}” with every email, transaction, alert and note in it. It cannot be undone.`}
        >
          <Confirm
            label="Delete this portfolio"
            title={`Delete “${house.name}”?`}
            text="Its companies, emails, transactions, alerts and notes are removed for good. Your other portfolios stay as they are."
            yes="Yes, delete it"
            action={removeWorkspace.bind(null, v.institutionId)}
          />
        </Panel>
      )}
    </div>
  );
}

async function Activity({ v }: { v: Viewer }) {
  const [log, ai] = await Promise.all([activityFor(v), spending(await getDb())]);
  return (
    <div className="grid grid-cols-1 items-start gap-4 @5xl:grid-cols-[minmax(0,1fr)_380px]">
      <Panel
        title="What people did"
        note={log.length ? `The latest ${count(log.length, "entry", "entries")}` : undefined}
        flush
      >
        {log.length ? (
          <ul className="rows">
            {log.map((a) => (
              <li key={a.id} className="px-5 py-2.5">
                <p className="[overflow-wrap:anywhere]">{a.summary}</p>
                <p className="text-meta text-muted-foreground">
                  {a.by ?? "Waterline"}, {moment(a.at)}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <Nothing icon="history" title="Nothing yet" />
        )}
      </Panel>
      <AiSpending x={ai} />
    </div>
  );
}

export default async function Settings({ searchParams }: { searchParams: Promise<Query> }) {
  const v = await requireViewer("/settings"),
    { part: wanted, company } = await searchParams,
    lead = v.role === "lead",
    part: Part = PARTS.find(([p]) => p === wanted)?.[0] ?? "thresholds";
  // Everything but the thresholds is for leads.
  if (!lead && part !== "thresholds") redirect("/settings");
  return (
    <Page>
      <PageHead
        title="Settings"
        sub={
          lead
            ? "What raises an alert, who can sign in, and which banks are trusted"
            : "The thresholds behind each company’s risk alerts"
        }
      />
      {lead && (
        <div className="mb-5">
          <LinkTabs
            label="Settings"
            items={PARTS.map(([p, label]) => ({
              href: p === "thresholds" ? "/settings" : `/settings?part=${p}`,
              label,
              on: p === part,
            }))}
          />
        </div>
      )}
      {part === "thresholds" ? (
        <Thresholds v={v} first={typeof company === "string" ? company : undefined} />
      ) : part === "people" ? (
        <People v={v} />
      ) : part === "banks" ? (
        <Banks v={v} />
      ) : part === "portfolio" ? (
        <Portfolio v={v} />
      ) : (
        <Activity v={v} />
      )}
    </Page>
  );
}
