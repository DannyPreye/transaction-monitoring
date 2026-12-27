import { AskRoom } from "@/components/ask-room";
import { LinkButton, Nothing, Panel } from "@/components/parts";
import { Page } from "@/components/page";
import { getDb } from "@/db";
import type { Query } from "@/lib/filters";
import { suggestions } from "@/lib/suggest";
import { earlier } from "@/server/ai/ask";
import { aiOn } from "@/server/ai/openrouter";
import { shownAnswer } from "@/server/ai/shown";
import { requireViewer } from "@/server/auth";
import { chartOf, myAlerts, myBooks } from "@/server/view";

export const metadata = { title: "Ask" };

export default async function Ask({ searchParams }: { searchParams: Promise<Query> }) {
  const { q } = await searchParams,
    v = await requireViewer("/ask"),
    [books, alerts] = await Promise.all([myBooks(v), myAlerts(v)]),
    active = books.filter((b) => b.entries.length);
  if (!active.length)
    return (
      <Page>
        <h1 className="mb-6">Ask about the money</h1>
        <Panel>
          <Nothing
            icon="compass"
            title="There is nothing to ask about yet"
            action={
              v.role === "lead" && (
                <LinkButton href="/import" icon="upload">
                  Import emails
                </LinkButton>
              )
            }
          >
            Answers come from imported transactions.
          </Nothing>
        </Panel>
      </Page>
    );
  const old = await earlier(await getDb(), v, books);
  return (
    <AskRoom
      // A new question from the search box starts afresh, even when this page is already open.
      key={typeof q === "string" ? q : "room"}
      charts={active.map((b) => ({ id: b.id, ...chartOf(b) }))}
      questions={suggestions(books)}
      earlier={old.map((a) => shownAnswer(a, books, alerts))}
      first={typeof q === "string" ? q.slice(0, 500) : undefined}
      on={aiOn()}
    />
  );
}
