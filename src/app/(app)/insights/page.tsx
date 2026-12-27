import { AskRoom } from "@/components/ask-room";
import { InsightCard } from "@/components/insight-card";
import { LinkButton, LinkTabs, Nothing, PageHead, Panel } from "@/components/parts";
import { Page } from "@/components/page";
import { getDb } from "@/db";
import type { Query } from "@/lib/filters";
import { suggestions } from "@/lib/suggest";
import { earlier } from "@/server/ai/ask";
import { aiOn } from "@/server/ai/openrouter";
import { shownAnswer, shownInsight } from "@/server/ai/shown";
import { requireViewer } from "@/server/auth";
import { chartOf, myAlerts, myBooks } from "@/server/view";

export const metadata = { title: "AI insights" };

export default async function Insights({ searchParams }: { searchParams: Promise<Query> }) {
  const { q, about } = await searchParams,
    v = await requireViewer(typeof about === "string" ? `/insights?about=${encodeURIComponent(about)}` : "/insights"),
    [books, alerts] = await Promise.all([myBooks(v), myAlerts(v)]),
    active = books.filter((b) => b.entries.length),
    // The whole portfolio is for people who see every company. Anyone else starts with their first one.
    whole = v.role === "lead" && active.length > 1,
    only = active.find((b) => b.id === about) ?? (whole ? undefined : active[0]);
  if (!active.length)
    return (
      <Page>
        <PageHead title="AI insights" />
        <Panel>
          <Nothing
            icon="compass"
            title="There is nothing to explain yet"
            action={
              v.role === "lead" && (
                <LinkButton href="/import" icon="upload">
                  Import notifications
                </LinkButton>
              )
            }
          >
            Insights and answers come from recorded transactions.
          </Nothing>
        </Panel>
      </Page>
    );
  const [insight, old] = await Promise.all([
      shownInsight(v, books, alerts, only?.id ?? null),
      getDb().then((db) => earlier(db, v, books)),
    ]),
    home = only && whole ? `/insights?about=${only.id}` : "/insights";
  return (
    <AskRoom
      // A new question from the search box starts afresh, even when this page is already open.
      key={typeof q === "string" ? q : "room"}
      charts={active.map((b) => ({ id: b.id, ...chartOf(b) }))}
      questions={suggestions(books)}
      earlier={old.map((a) => shownAnswer(a, books, alerts))}
      first={typeof q === "string" ? q.slice(0, 500) : undefined}
      on={aiOn()}
      home={home}
    >
      {active.length > 1 && (
        <LinkTabs
          label="What the insight is about"
          items={[
            ...(whole ? [{ href: "/insights", label: "Whole portfolio", on: !only }] : []),
            ...active.map((b) => ({ href: `/insights?about=${b.id}`, label: b.name, on: only === b })),
          ]}
        />
      )}
      {insight && (
        <InsightCard
          x={insight}
          companyId={only?.id ?? null}
          name={only ? only.name : `the ${v.institution} portfolio`}
        />
      )}
    </AskRoom>
  );
}
