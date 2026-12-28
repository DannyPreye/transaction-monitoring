import Link from "@/components/link";
import { Arrivals } from "@/components/arrivals";
import { Decide, Undo } from "@/components/held-forms";
import { Icon } from "@/components/icons";
import { Page } from "@/components/page";
import { BackLink, PageHead, Panel } from "@/components/parts";
import { SourceEmail } from "@/components/source-email";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { bankName } from "@/lib/banks";
import { naira, signed } from "@/lib/money";
import { HOLDS, RESULTS } from "@/lib/results";
import { readStored, unpack } from "@/lib/stored";
import { dayOf, forInput, moment, momentShort } from "@/lib/time";
import { traceOf } from "@/lib/trace";
import { shortName } from "@/lib/words";
import { requireLead } from "@/server/auth";
import { bornOut, evidence, type Evidence } from "@/server/held";
import { emailWith, orMissing } from "@/server/records";
import { myBanks, myBooks } from "@/server/view";

export const metadata = { title: "Notification" };

const none = <span className="text-faint">not given</span>;
/** What the figures suggest about an unclear email. A hint for the person deciding, never a decision. */
function Hint({ of, name }: { of: Evidence; name: string }) {
  const says =
    of.say === "no-movement"
      ? `The next bank-reported balance, with ${of.next.reference} on ${momentShort(of.next.at)}, matches the estimate without this payment. It looks as if no money moved.`
      : of.say === "moved"
        ? `The next bank-reported balance, with ${of.next.reference} on ${momentShort(of.next.at)}, is ${naira(of.amount)} ${of.kind === "credit" ? "more" : "less"} than the estimate. That fits a ${of.kind} of ${naira(of.amount)}.`
        : of.say === "neither"
          ? `The next bank-reported balance, with ${of.next.reference} on ${momentShort(of.next.at)}, does not fit with this payment or without it, so the figures cannot settle it.`
          : `The bank has given no balance for ${name} since then, so the figures cannot settle it.`;
  return (
    <Alert variant={of.say === "unknown" || of.say === "neither" ? "default" : "good"} className="mb-5">
      <Icon name="scale" />
      <AlertTitle>What the balances suggest</AlertTitle>
      <AlertDescription>{says}</AlertDescription>
    </Alert>
  );
}
/** For two emails that contradict each other: which one the bank's next balance fits. */
function Fits({ of }: { of: ReturnType<typeof bornOut> }) {
  return (
    <Alert variant={of ? "good" : "default"} className="mb-5">
      <Icon name="scale" />
      <AlertTitle>What the balances suggest</AlertTitle>
      <AlertDescription>
        {of
          ? `The bank’s next balance, with ${of.next.reference} on ${momentShort(of.next.at)}, fits ${of.fits === "record" ? "what is recorded, not this one" : "this one, not what is recorded"}.`
          : "The bank has given no balance since then that settles it."}
      </AlertDescription>
    </Alert>
  );
}

export default async function EmailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params,
    v = await requireLead(`/emails/${id}`),
    [e, books, banks] = await Promise.all([orMissing(emailWith(v, id)), myBooks(v), myBanks(v)]),
    said = unpack(e.parts),
    { text, marks } = traceOf(e),
    book = books.find((b) => b.accounts.some((a) => a.bank === said.bank && a.last4 === said.last4)),
    account = book?.accounts.find((a) => a.bank === said.bank && a.last4 === said.last4),
    had =
      said.reference && account
        ? book?.entries.find((x) => x.accountId === account.id && x.reference === said.reference)
        : undefined,
    refused =
      said.reference && account && !had
        ? book?.refused.find((x) => x.accountId === account.id && x.reference === said.reference)
        : undefined,
    held = e.result === "held",
    reading = readStored(e, banks),
    says = reading.result,
    old = had ?? refused,
    hint =
      held && book && account && said.occurredAt && e.reason !== "conflict" && e.reason !== "early"
        ? evidence(book.entries, account.id, said.occurredAt, {
            kind: said.kind,
            amount: e.reason === "amount" ? null : said.amount,
          })
        : null;
  const way = (kind: string) => (kind === "credit" ? "Credit" : "Debit"),
    went = (through: boolean) => (through ? "Went through" : "Failed"),
    compare =
      held && e.reason === "conflict" && old
        ? [
            ...(refused || says === "failed"
              ? [{ what: "Outcome", now: went(!refused), here: went(says !== "failed") }]
              : []),
            { what: "Amount", now: naira(old.amount), here: said.amount ? naira(said.amount) : null },
            ...(had ? [{ what: "Type", now: way(had.kind), here: said.kind && way(said.kind) }] : []),
            { what: "Date and time", now: moment(old.at), here: said.occurredAt && moment(said.occurredAt) },
            ...(had
              ? [
                  {
                    what: "Bank-reported balance",
                    now: had.reported === null ? null : naira(had.reported),
                    here: said.balance === null ? null : naira(said.balance),
                  },
                ]
              : []),
          ]
        : null,
    // What each of the two does to the balance.
    [now, here] = [
      had ? signed(had.kind, had.amount) : 0,
      says !== "failed" && said.kind && said.amount ? signed(said.kind, said.amount) : 0,
    ];
  return (
    <Page>
      <BackLink
        href={held || e.settledAt ? "/held" : "/import"}
        label={held || e.settledAt ? "Notifications to review" : "Import notifications"}
      />
      <PageHead
        title={
          held
            ? e.reason
              ? HOLDS[e.reason]
              : "This notification needs review"
            : e.result === "dismissed"
              ? "Set aside"
              : RESULTS[e.result].one
        }
        sub={<span className="block max-w-[80ch] text-base text-foreground">{e.why}</span>}
      />
      <SourceEmail
        title="What it says"
        read={[
          {
            label: "Bank and account",
            value: said.last4
              ? `${said.bank ? bankName(said.bank) : "Ends in"} ••${said.last4}${book ? `, ${book.name}` : ""}`
              : none,
            field: "account",
          },
          {
            label: "Type",
            value: said.kind ? way(said.kind) : none,
            field: "kind",
          },
          { label: "Amount", value: said.amount ? naira(said.amount) : none, field: "amount" },
          { label: "Date and time", value: said.occurredAt ? moment(said.occurredAt) : none, field: "time" },
          { label: "Description", value: said.about ?? none, field: "about" },
          {
            label: "Reference",
            value: said.reference ? <span className="code">{said.reference}</span> : none,
            field: "reference",
          },
          {
            label: "Bank-reported balance",
            value: said.balance === null ? none : naira(said.balance),
            field: "balance",
          },
        ]}
        text={text}
        marks={marks}
        head={{
          from: e.sender,
          to: e.recipient,
          subject: e.subject,
          sent: e.sentAt && moment(e.sentAt),
          row: e.row !== null,
        }}
        below={
          held && e.reason ? (
            <Panel title="What should happen with it?">
              {hint && <Hint of={hint} name={shortName(book!.name)} />}
              {compare && now !== here && <Fits of={bornOut(book!.entries, account!.id, old!, now, here)} />}
              {compare && (
                <div className="-mx-5 mb-5">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{said.reference}</TableHead>
                        <TableHead className="text-right">Recorded</TableHead>
                        <TableHead className="text-right">This one</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {compare.map((c) => (
                        <TableRow key={c.what}>
                          <TableCell>{c.what}</TableCell>
                          <TableCell className="num text-right">{c.now ?? none}</TableCell>
                          <TableCell
                            className={`num text-right ${c.here && c.here !== c.now ? "bg-marker/45 font-semibold" : ""}`}
                          >
                            {c.here ?? none}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
              <Decide
                id={e.id}
                reason={e.reason}
                replace={!!old && (says === "alert" || says === "failed")}
                known={{
                  accountId: account?.id ?? null,
                  kind: said.kind,
                  amount: !!said.amount && e.reason !== "amount",
                  occurredAt: said.occurredAt && forInput(said.occurredAt),
                  reference: !!said.reference && !said.made,
                  about: !!said.about,
                  outcome: reading.failed ? "failed" : e.reason === "status" ? "open" : null,
                }}
                accounts={books.flatMap((b) =>
                  b.accounts.map((a) => ({ id: a.id, label: `${b.name}, ${bankName(a.bank)} ••${a.last4}` })),
                )}
                companies={books.map((b) => ({ id: b.id, name: b.name }))}
                banks={banks.map((b) => b.name)}
                unknown={{ bank: said.bank, last4: said.last4, openedOn: dayOf(said.occurredAt ?? new Date()) }}
              />
            </Panel>
          ) : (
            <Panel title="What became of it">
              {e.transactionId ? (
                <p>
                  {e.result === "posted" ? "It is recorded as " : "It is about a payment that is already recorded: "}
                  <Link className="link code" href={`/transactions/${e.transactionId}`}>
                    {said.reference ?? "this transaction"}
                  </Link>
                  .
                </p>
              ) : (
                <p>
                  {e.result === "failed"
                    ? "The payment failed, so no money moved. It is kept as a risk alert and counted in no total."
                    : "It does not count in any figure."}
                </p>
              )}
              {e.settledAt && (
                <>
                  <p className="mt-3 [overflow-wrap:anywhere]">“{e.settledWhy}”</p>
                  <p className="mb-4 text-meta text-muted-foreground">
                    {e.settledBy ?? "Someone"}, {moment(e.settledAt)}
                  </p>
                  {e.reason === "conflict" && e.result !== "dismissed" ? (
                    <p className="text-meta text-muted-foreground">
                      It took the place of another one. To go back, undo the decision on that one, under{" "}
                      <Link className="link" href="/held">
                        notifications to review
                      </Link>
                      .
                    </p>
                  ) : (
                    e.reason && <Undo id={e.id} />
                  )}
                </>
              )}
            </Panel>
          )
        }
      >
        <Arrivals of={e} linked />
        {e.forwardedBy && <p className="mt-2">Forwarded by {e.forwardedBy}</p>}
      </SourceEmail>
    </Page>
  );
}
