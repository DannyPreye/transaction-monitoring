import Link from "@/components/link";
import { DropZone } from "@/components/drop-zone";
import { Icon } from "@/components/icons";
import { Page } from "@/components/page";
import { LinkButton, PageHead, Panel } from "@/components/parts";
import { ResultStrip } from "@/components/result-strip";
import { Button } from "@/components/ui/button";
import { count } from "@/lib/money";
import { LINE_RESULTS, RESULTS } from "@/lib/results";
import { moment } from "@/lib/time";
import { requireLead } from "@/server/auth";
import { importsFor } from "@/server/records";
import { waiting } from "@/server/view";

export const metadata = { title: "Import" };

const RULES = [
  {
    icon: "check",
    title: "Import it twice, nothing changes",
    text: "One bank reference on one account is one payment, however many emails mention it.",
  },
  {
    icon: "clock",
    title: "Late emails find their place",
    text: "Balances and alerts after that moment are worked out again.",
  },
  {
    icon: "eye",
    title: "Doubtful ones wait for you",
    text: "Anything unclear is held and counted nowhere until you decide.",
  },
] as const;

export default async function Import() {
  const v = await requireLead("/import"),
    [past, now] = [await importsFor(v), await waiting(v)];
  return (
    <Page>
      <PageHead
        title="Import emails"
        sub="Balances, alerts and history update as soon as they are read"
        actions={
          now.held > 0 && (
            <LinkButton href="/held" variant="outline" icon="mail">
              {count(now.held, "email")} waiting for a decision
            </LinkButton>
          )
        }
      />
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_350px]">
        <div className="grid grid-cols-1 gap-4">
          <DropZone />
          <Panel title="Earlier imports" flush>
            {past.length ? (
              <ul className="rows">
                {past.map((i) => (
                  <li
                    key={i.id}
                    className="relative grid gap-x-6 gap-y-2 px-5 py-3.5 hover:bg-muted md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] md:items-center"
                  >
                    <div className="min-w-0">
                      <Link href={`/import/${i.id}`} className="cover font-semibold [overflow-wrap:anywhere]">
                        {i.fileName}
                      </Link>
                      <p className="text-meta text-muted-foreground">
                        {count(i.total, "email")}, {moment(i.importedAt)}
                        {i.by && `, ${i.by}`}
                      </p>
                    </div>
                    <div className="min-w-0">
                      <ResultStrip counts={i.counts} total={i.total} />
                      <p className="mt-1.5 text-meta text-muted-foreground">
                        {LINE_RESULTS.filter((r) => i.counts[r])
                          .map((r) => `${i.counts[r]} ${RESULTS[r].many.toLowerCase()}`)
                          .join(", ")}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-5 text-muted-foreground">Nothing has been imported yet.</p>
            )}
          </Panel>
        </div>
        <aside className="grid grid-cols-1 gap-4">
          <Panel title="Safe to repeat">
            <ul className="grid grid-cols-1 gap-4">
              {RULES.map((r) => (
                <li key={r.title} className="flex items-start gap-3">
                  <Icon name={r.icon} className="mt-0.5 text-water" />
                  <div>
                    <div className="font-semibold">{r.title}</div>
                    <p className="text-meta text-muted-foreground">{r.text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title="Test the difficult cases">
            <p className="text-muted-foreground">
              A small file of made-up emails: new, out of order, repeated, contradicting, unknown account, refused, in
              dollars, and one from an impostor.
              {!v.practice &&
                " Importing it here adds to these figures. Use the practice login to keep them as they are."}
            </p>
            <Button variant="outline" asChild className="mt-4">
              <a href="/import/sample" download>
                <Icon name="download" />
                Download the test emails
              </a>
            </Button>
          </Panel>
        </aside>
      </div>
    </Page>
  );
}
