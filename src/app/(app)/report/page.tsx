import Link from "@/components/link";
import { Icon } from "@/components/icons";
import { Page } from "@/components/page";
import { LinkTabs, Nothing, PageHead, Panel } from "@/components/parts";
import { ReportSheet } from "@/components/report-sheet";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { WriteReport } from "@/components/write-report";
import { getDb } from "@/db";
import type { Query } from "@/lib/filters";
import { period } from "@/lib/report";
import { moment } from "@/lib/time";
import { NotFound } from "@/server/access";
import { aiOn } from "@/server/ai/openrouter";
import { requireViewer } from "@/server/auth";
import { earlierReports, reportOn, savedReport, type ShownReport } from "@/server/reports";
import { myBooks } from "@/server/view";

export const metadata = { title: "Reports" };

const Download = ({ href, second }: { href: string; /** Something else matters more. */ second?: boolean }) => (
  <Button asChild variant={second ? "outline" : "default"}>
    <a href={href} download>
      <Icon name="download" />
      Download PDF
    </a>
  </Button>
);
/** One from the list of earlier ones. Nothing when it is gone, or belongs to somebody else. */
async function chosen(id: Query[string], open: (id: string) => Promise<ShownReport["report"]>) {
  if (typeof id !== "string") return null;
  try {
    return { id, report: await open(id), current: true };
  } catch (e) {
    if (e instanceof NotFound) return null;
    throw e;
  }
}

/** Monitoring reports, on one company or for a lead on the whole portfolio: to read here, or to save as a PDF. */
export default async function Reports({ searchParams }: { searchParams: Promise<Query> }) {
  const { company, report } = await searchParams,
    v = await requireViewer(typeof company === "string" ? `/report?company=${encodeURIComponent(company)}` : "/report"),
    books = await myBooks(v),
    active = books.filter((b) => b.entries.length),
    // Someone who sees one company gets that one. A wrong address gives the choice, not an error.
    only = active.find((b) => b.id === company) ?? (active.length === 1 || v.role !== "lead" ? active[0] : undefined);
  if (!active.length)
    return (
      <Page>
        <PageHead title="Reports" />
        <Panel>
          <Nothing icon="file" title="There is nothing to report yet">
            A report needs imported transactions.
          </Nothing>
        </Panel>
      </Page>
    );
  const db = await getDb(),
    about = only?.id ?? null,
    [older, list] = await Promise.all([
      chosen(report, (id) => savedReport(db, v, books, id)),
      earlierReports(db, v, books, about),
    ]),
    shown = older ?? (await reportOn(db, v, books, about)),
    here = about ? `/report?company=${about}` : "/report",
    file = shown.id ? `/report/${shown.id}/pdf` : `/report/pdf${about ? `?company=${about}` : ""}`,
    byAi = shown.report.words.by === "ai",
    on = aiOn();
  return (
    <Page className="max-w-[1000px]">
      <PageHead
        title="Reports"
        sub="How things stand, put into words by AI from figures the app worked out. Read it here, or save it as a PDF."
        actions={
          active.length > 1 && (
            <LinkTabs
              label="What the report covers"
              items={[
                ...(v.role === "lead" ? [{ href: "/report", label: "Whole portfolio", on: !only }] : []),
                ...active.map((b) => ({ href: `/report?company=${b.id}`, label: b.name, on: only === b })),
              ]}
            />
          )
        }
      />
      <div className="mb-4 grid justify-items-start gap-3">
        {older ? (
          <>
            <Alert>
              <Icon name="clock" />
              <AlertDescription className="block">
                This is the report from {moment(older.report.at)}, as it was written then.{" "}
                <Link href={here} className="link">
                  Open the newest one
                </Link>
              </AlertDescription>
            </Alert>
            <Download href={file} />
          </>
        ) : byAi && shown.current ? (
          <Download href={file} />
        ) : (
          <>
            <p className="max-w-[75ch] text-muted-foreground">
              {byAi
                ? "Transactions, alerts or observations have changed since AI wrote this report, so they are not in it."
                : on
                  ? "AI has not written this report yet. Until it has, fixed rules put the same figures into words."
                  : "AI is not switched on here, so fixed rules put the figures into words."}
            </p>
            {on ? (
              <WriteReport key={about ?? "all"} companyId={about} again={byAi}>
                <Download href={file} second />
              </WriteReport>
            ) : (
              <Download href={file} />
            )}
          </>
        )}
      </div>
      <ReportSheet r={shown.report} />
      {list.length > 0 && (
        <Panel title="Written before" className="mt-4" flush>
          <ul className="rows">
            {list.map((x) => (
              <li
                key={x.id}
                className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-5 py-2.5 max-sm:px-4"
              >
                <span className="min-w-0">
                  <Link href={`${here}${about ? "&" : "?"}report=${x.id}`} className="link inline-block min-h-6">
                    {period(x.from, x.to)}
                  </Link>
                  <span className="block text-meta text-muted-foreground">
                    Written {moment(x.at)}
                    {x.by && `, asked for by ${x.by}`}
                    {x.id === shown.id && ". This is the one above"}
                  </span>
                </span>
                <a
                  href={`/report/${x.id}/pdf`}
                  download
                  aria-label={`PDF of the report written ${moment(x.at)}`}
                  className="link inline-flex min-h-6 items-center gap-1.5"
                >
                  <Icon name="download" size={16} />
                  PDF
                </a>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </Page>
  );
}
