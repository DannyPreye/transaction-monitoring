import { AccountForm } from "@/components/account-form";
import { AiSpending } from "@/components/ai-spending";
import { LimitsForm } from "@/components/limits-form";
import { Page } from "@/components/page";
import { Facts, PageHead, Panel } from "@/components/parts";
import { SidePanel } from "@/components/side-panel";
import { StartAgain } from "@/components/start-again";
import { DeletePortfolio } from "@/components/delete-portfolio";
import { getDb } from "@/db";
import { bankName } from "@/lib/banks";
import type { Query } from "@/lib/filters";
import { count, naira } from "@/lib/money";
import { RULES } from "@/lib/rules";
import { dayText, moment } from "@/lib/time";
import { spending } from "@/server/ai/openrouter";
import { requireViewer } from "@/server/auth";
import { activityFor, peopleFor } from "@/server/records";
import { myBanks, myBooks } from "@/server/view";

export const metadata = { title: "Settings" };

export default async function Settings({ searchParams }: { searchParams: Promise<Query> }) {
  const v = await requireViewer("/settings"),
    { company } = await searchParams,
    [books, banks] = await Promise.all([myBooks(v), myBanks(v)]),
    lead = v.role === "lead",
    // Coming from one company, its thresholds are first.
    list = [...books].sort((a, b) => Number(b.id === company) - Number(a.id === company)),
    people = lead ? await peopleFor(v) : [],
    log = lead ? await activityFor(v) : [],
    ai = lead ? await spending(await getDb()) : null;
  return (
    <Page>
      <PageHead
        title="Settings"
        sub={
          lead
            ? "Each company has its own risk thresholds. Saving them works out its alerts again."
            : "The thresholds behind each company’s risk alerts"
        }
        actions={
          lead && (
            <SidePanel
              label="Add a bank account"
              icon="plus"
              title="Add a bank account"
              intro="Notifications that were waiting for this account are read as soon as it is added."
            >
              <AccountForm
                companies={books.map((b) => ({ id: b.id, name: b.name }))}
                banks={banks.map((b) => ({ id: b.id, name: b.name }))}
                openedOn={books[0]?.openedOn ?? "2026-12-21"}
              />
            </SidePanel>
          )
        }
      />
      <div className="grid grid-cols-1 items-start gap-4 @5xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="grid grid-cols-1 gap-4">
          {list.map((b) => (
            <Panel
              key={b.id}
              id={b.id}
              title={b.name}
              note={b.accounts
                .map(
                  (a) => `${bankName(a.bank)} ••${a.last4}, opened with ${naira(a.opening)} on ${dayText(a.openedOn)}`,
                )
                .join(". ")}
            >
              {lead ? (
                <LimitsForm companyId={b.id} limits={b.limits} />
              ) : (
                <Facts items={RULES.map((r) => [r.name, r.about(b.limits)])} />
              )}
            </Panel>
          ))}
        </div>
        {lead && (
          <aside className="grid grid-cols-1 gap-4">
            <Panel title="Who can see what" flush>
              <ul className="rows">
                {people.map((p) => (
                  <li key={p.id} className="px-5 py-3">
                    <div className="font-semibold">{p.name}</div>
                    <div className="text-meta text-muted-foreground [overflow-wrap:anywhere]">{p.email}</div>
                    <div className="text-meta">
                      {p.role === "lead"
                        ? "Every company. Can import, review notifications and change thresholds"
                        : p.companies.length
                          ? `${p.companies.join(", ")} only. Can read, resolve alerts and record observations`
                          : "No companies yet"}
                    </div>
                  </li>
                ))}
              </ul>
            </Panel>
            <Panel
              title="Banks it reads"
              note="Only emails from these addresses are trusted as a bank’s notifications"
              flush
            >
              <ul className="rows">
                {banks.map((b) => (
                  <li key={b.id} className="px-5 py-2.5">
                    <span className="font-semibold">{b.name}</span>{" "}
                    <span className="text-muted-foreground [overflow-wrap:anywhere]">{b.domains.join(", ")}</span>
                  </li>
                ))}
              </ul>
            </Panel>
            {v.own && (
              <Panel
                title="Delete this portfolio"
                note={`Removes “${v.institution}” with every email, transaction, alert and note in it. It cannot be undone.`}
              >
                <DeletePortfolio id={v.institutionId} name={v.institution} />
              </Panel>
            )}
            {v.practice && !v.own && (
              <Panel
                title="Start the practice again"
                note="Removes every email, transaction, alert and note in this portfolio. The two companies stay."
              >
                <StartAgain workspace={v.institutionId} />
              </Panel>
            )}
            {ai && <AiSpending x={ai} />}
            <Panel title="What people did" flush>
              {log.length ? (
                <ul className="rows max-h-[560px] overflow-y-auto" tabIndex={0} aria-label="What people did">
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
                <p className="px-5 py-4 text-muted-foreground">Nothing yet.</p>
              )}
            </Panel>
          </aside>
        )}
      </div>
      <p className="sr-only">{count(books.length, "company", "companies")}</p>
    </Page>
  );
}
