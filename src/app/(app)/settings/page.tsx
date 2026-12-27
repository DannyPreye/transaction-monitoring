import { AccountForm } from "@/components/account-form";
import { AiSpending } from "@/components/ai-spending";
import { LimitsForm } from "@/components/limits-form";
import { Page } from "@/components/page";
import { Facts, PageHead, Panel } from "@/components/parts";
import { SidePanel } from "@/components/side-panel";
import { StartAgain } from "@/components/start-again";
import { getDb } from "@/db";
import { bankName } from "@/lib/banks";
import type { Query } from "@/lib/filters";
import { count, naira } from "@/lib/money";
import { RULES } from "@/lib/rules";
import { dayText, moment } from "@/lib/time";
import { spending } from "@/server/ai/openrouter";
import { requireViewer } from "@/server/auth";
import { activityFor, peopleFor } from "@/server/records";
import { myBooks } from "@/server/view";

export const metadata = { title: "Settings" };

export default async function Settings({ searchParams }: { searchParams: Promise<Query> }) {
  const v = await requireViewer("/settings"),
    { company } = await searchParams,
    books = await myBooks(v),
    lead = v.role === "lead",
    // Coming from one company, its limits are first.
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
            ? "Each company has its own limits. Saving them works its alerts out again"
            : "The limits behind each company’s alerts"
        }
        actions={
          lead && (
            <SidePanel
              label="Add a bank account"
              icon="plus"
              title="Add a bank account"
              intro="Emails that were waiting for this account are read again as soon as it is added."
            >
              <AccountForm
                companies={books.map((b) => ({ id: b.id, name: b.name }))}
                openedOn={books[0]?.openedOn ?? "2026-12-21"}
              />
            </SidePanel>
          )
        }
      />
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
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
                <LimitsForm key={JSON.stringify(b.limits)} companyId={b.id} limits={b.limits} />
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
                        ? "Every company. Can import, decide on emails and change limits"
                        : p.companies.length
                          ? `${p.companies.join(", ")} only. Can read, resolve alerts and write notes`
                          : "No companies yet"}
                    </div>
                  </li>
                ))}
              </ul>
            </Panel>
            {v.practice && (
              <Panel
                title="Start the practice again"
                note="Removes every email, transaction, alert and note in this workspace. The two companies stay."
              >
                <StartAgain />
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
