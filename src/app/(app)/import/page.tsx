import Link from "@/components/link";
import { Icon, type IconName } from "@/components/icons";
import { Loader } from "@/components/loader";
import { Mailboxes } from "@/components/mailboxes";
import { Page } from "@/components/page";
import { LinkButton, PageHead, Panel } from "@/components/parts";
import { ResultStrip } from "@/components/result-strip";
import { getDb } from "@/db";
import { bankName } from "@/lib/banks";
import type { Query } from "@/lib/filters";
import { count } from "@/lib/money";
import { ENTRY, tally } from "@/lib/results";
import { moment } from "@/lib/time";
import { requireLead } from "@/server/auth";
import { importsFor } from "@/server/records";
import { missingFrom } from "@/server/setup";
import { myBanks, myBooks, myMailboxes, waiting } from "@/server/view";

export const metadata = { title: "Import notifications" };

const KINDS = [
  ["A mailbox", "Connect the one that gets the bank’s emails, and new ones come in by themselves."],
  [
    "Emails from a bank",
    "A saved mailbox (.mbox), single emails (.eml), a ZIP of either, or a .csv with From, Subject and Body columns. Any bank’s layout.",
  ],
  [
    "A bank statement, or any table of transactions",
    "A .csv with a date, a description and the amount: with a type, or with money in and money out apart. Bank and account can be columns, or lines above the table.",
  ],
  ["One notification", "An email or a text message, pasted in."],
  [
    "A list of accounts",
    "Company, bank, last four digits, opening balance and thresholds. It fills in the form that sets them up.",
  ],
];
const STEPS: { icon: IconName; title: string; text: string }[] = [
  {
    icon: "mail",
    title: "Read",
    text: "Fixed rules take the account, amount, type, date, description, reference and balance. AI is not used for this.",
  },
  {
    icon: "building",
    title: "Matched",
    text: "The sender’s address and the last four digits decide which bank account and company it belongs to.",
  },
  {
    icon: "check",
    title: "Checked and recorded once",
    text: "One bank reference on one account is one transaction, however many times it comes in. Late ones go where they belong in time.",
  },
  {
    icon: "eye",
    title: "Kept for review when unclear",
    text: "Anything missing, unknown or contradicting is counted in no figure until a person decides.",
  },
];

export default async function Import({ searchParams }: { searchParams: Promise<Query> }) {
  const v = await requireLead("/import"),
    { company } = await searchParams,
    [past, now, missing, books, banks, mailboxes] = await Promise.all([
      importsFor(v),
      waiting(v),
      missingFrom(await getDb(), v),
      myBooks(v),
      myBanks(v),
      myMailboxes(v),
    ]),
    // Accounts that a sender who can never be a bank writes about are for the review page.
    refused = new Set(missing.senders.filter((s) => s.refused).map((s) => s.domain)),
    // Which account a statement is for is only clear when the company has one.
    theirs = books.find((b) => b.id === company)?.accounts ?? [],
    fresh = missing.accounts.filter((a) => a.bank || (a.domain && !refused.has(a.domain))).length;
  return (
    <Page>
      <PageHead
        title="Import notifications"
        sub="Load what banks send about transactions. Every page updates as soon as it is read."
        actions={
          !mailboxes.length && (
            <LinkButton href="/import/mailbox" icon="mail" variant="outline">
              Connect a mailbox
            </LinkButton>
          )
        }
      />
      <div className="grid grid-cols-1 items-start gap-4 @5xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="grid min-w-0 grid-cols-1 gap-4">
          <Loader
            banks={banks.map((b) => b.name)}
            chosen={theirs.length === 1 ? theirs[0].id : undefined}
            accounts={books.flatMap((b) =>
              b.accounts.map((a) => ({
                id: a.id,
                label: `${b.name}, ${bankName(a.bank)} ••${a.last4}`,
                bank: a.bank,
              })),
            )}
          />
          <Mailboxes list={mailboxes} />
          {(now.held > 0 || fresh > 0) && (
            <ul className="grid grid-cols-1 gap-3 @2xl:grid-cols-2">
              {now.held > 0 && (
                <li className="relative flex items-start gap-3 rounded-xl border border-amber/30 bg-amber-wash px-4 py-3.5 hover:border-amber">
                  <Icon name="inbox" className="mt-0.5 text-amber" />
                  <Link href="/held" className="cover min-w-0">
                    <span className="block font-semibold">{count(now.held, "notification")} to review</span>
                    <span className="text-meta">Not counted in any figure until you decide</span>
                  </Link>
                </li>
              )}
              {fresh > 0 && (
                <li className="relative flex items-start gap-3 rounded-xl border bg-card px-4 py-3.5 hover:border-water">
                  <Icon name="bank" className="mt-0.5 text-water" />
                  <Link href="/setup" className="cover min-w-0">
                    <span className="block font-semibold">{count(fresh, "account")} not set up here</span>
                    <span className="text-meta text-muted-foreground">
                      Mentioned in the notifications. Add {fresh === 1 ? "it, or leave it" : "them, or leave them"}
                    </span>
                  </Link>
                </li>
              )}
            </ul>
          )}
          <Panel title="Import history" flush>
            {past.length ? (
              <ul className="rows">
                {past.map((i) => (
                  <li
                    key={i.id}
                    className="relative grid gap-x-6 gap-y-2 px-5 py-3.5 hover:bg-muted md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] md:items-center max-sm:px-4"
                  >
                    <div className="min-w-0">
                      <Link href={`/import/${i.id}`} className="cover font-semibold [overflow-wrap:anywhere]">
                        {i.fileName}
                      </Link>
                      <p className="text-meta text-muted-foreground">
                        {count(i.total, ENTRY[i.format])}, {moment(i.importedAt)}
                        {i.by ? `, ${i.by}` : i.format === "mailbox" && ", came in by itself"}
                      </p>
                    </div>
                    <div className="min-w-0">
                      <ResultStrip counts={i.counts} total={i.total} />
                      <p className="mt-1.5 text-meta text-muted-foreground">{tally(i.counts)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-5 text-muted-foreground max-sm:px-4">Nothing has been imported yet.</p>
            )}
          </Panel>
        </div>
        <aside className="grid min-w-0 grid-cols-1 gap-4">
          <Panel title="What you can load">
            <dl className="grid grid-cols-1 gap-4">
              {KINDS.map(([title, text]) => (
                <div key={title}>
                  <dt className="font-semibold">{title}</dt>
                  <dd className="text-meta text-muted-foreground">{text}</dd>
                </div>
              ))}
            </dl>
            <a
              href="/transactions-template.csv"
              download
              className="link mt-4 inline-flex items-center gap-2 font-semibold"
            >
              <Icon name="download" size={17} />
              Empty table to fill in (.csv)
            </a>
          </Panel>
          <Panel title="What happens to each one">
            <ol className="grid grid-cols-1 gap-4">
              {STEPS.map((r) => (
                <li key={r.title} className="flex items-start gap-3">
                  <Icon name={r.icon} className="mt-0.5 text-water" />
                  <div>
                    <div className="font-semibold">{r.title}</div>
                    <p className="text-meta text-muted-foreground">{r.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Panel>
        </aside>
      </div>
    </Page>
  );
}
