import Link from "next/link";
import { Arrivals } from "@/components/arrivals";
import { Decide, Undo } from "@/components/held-forms";
import { Icon } from "@/components/icons";
import { Page } from "@/components/page";
import { BackLink, PageHead, Panel } from "@/components/parts";
import { SourceEmail } from "@/components/source-email";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { bankName } from "@/lib/banks";
import { readAlert } from "@/lib/banks/read";
import { naira } from "@/lib/money";
import { HOLDS, RESULTS } from "@/lib/results";
import { unpack } from "@/lib/stored";
import { forInput, moment, momentShort } from "@/lib/time";
import { traceOf } from "@/lib/trace";
import { shortName } from "@/lib/words";
import { requireLead } from "@/server/auth";
import { evidence, type Evidence } from "@/server/held";
import { emailWith, orMissing } from "@/server/records";
import { myBooks } from "@/server/view";

export const metadata = { title: "Email" };

const none = <span className="text-faint">not given</span>;
/** What the figures suggest about an unclear email. A hint for the person deciding, never a decision. */
function Hint({ of, name }: { of: Evidence; name: string }) {
  const says =
    of.say === "no-movement"
      ? `The bank’s next balance, with ${of.next.reference} on ${momentShort(of.next.at)}, matches ours without this payment. It looks as if no money moved.`
      : of.say === "moved"
        ? `The bank’s next balance, with ${of.next.reference} on ${momentShort(of.next.at)}, is ${naira(of.amount)} ${of.kind === "credit" ? "more" : "less"} than ours. That fits a payment ${of.kind === "credit" ? "in" : "out"} of ${naira(of.amount)}.`
        : `The bank has given no balance for ${name} since then, so the figures cannot settle it.`;
  return (
    <Alert variant={of.say === "unknown" ? "default" : "good"} className="mb-5">
      <Icon name="scale" />
      <AlertTitle>What the balances suggest</AlertTitle>
      <AlertDescription>{says}</AlertDescription>
    </Alert>
  );
}

export default async function EmailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params,
    v = await requireLead(`/emails/${id}`),
    [e, books] = [await orMissing(emailWith(v, id)), await myBooks(v)],
    said = unpack(e.parts),
    { text, marks } = traceOf({ from: e.sender, html: e.html, body: e.body }),
    book = books.find((b) => b.accounts.some((a) => a.bank === said.bank && a.last4 === said.last4)),
    account = book?.accounts.find((a) => a.bank === said.bank && a.last4 === said.last4),
    had =
      said.reference && account
        ? book?.entries.find((x) => x.accountId === account.id && x.reference === said.reference)
        : undefined,
    held = e.result === "held",
    hint =
      held && book && account && said.occurredAt && e.reason !== "conflict" && e.reason !== "early"
        ? evidence(book.entries, account.id, said.occurredAt, said.kind)
        : null;
  const compare =
    held && e.reason === "conflict" && had
      ? [
          { what: "Amount", now: naira(had.amount), here: said.amount ? naira(said.amount) : null },
          {
            what: "Which way",
            now: had.kind === "credit" ? "Money in" : "Money out",
            here: said.kind && (said.kind === "credit" ? "Money in" : "Money out"),
          },
          { what: "Date and time", now: moment(had.at), here: said.occurredAt && moment(said.occurredAt) },
          {
            what: "Balance after",
            now: had.reported === null ? null : naira(had.reported),
            here: said.balance === null ? null : naira(said.balance),
          },
        ]
      : null;
  return (
    <Page>
      <BackLink
        href={held || e.settledAt ? "/held" : "/import"}
        label={held || e.settledAt ? "Waiting emails" : "Import"}
      />
      <PageHead
        title={
          held
            ? e.reason
              ? HOLDS[e.reason]
              : "This email needs a look"
            : e.result === "dismissed"
              ? "Set aside"
              : RESULTS[e.result].one
        }
        sub={<span className="block max-w-[80ch] text-base text-foreground">{e.why}</span>}
      />
      <SourceEmail
        title={held ? "What it says so far" : "What it says"}
        read={[
          {
            label: "Account",
            value: said.last4
              ? `${said.bank ? bankName(said.bank) : "Ends in"} ••${said.last4}${book ? `, ${book.name}` : ""}`
              : none,
            field: "account",
          },
          {
            label: "Which way",
            value: said.kind ? (said.kind === "credit" ? "Money in" : "Money out") : none,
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
          { label: "Balance", value: said.balance === null ? none : naira(said.balance), field: "balance" },
        ]}
        text={text}
        marks={marks}
        head={{ from: e.sender, to: e.recipient, subject: e.subject, sent: e.sentAt && moment(e.sentAt) }}
        below={
          held && e.reason ? (
            <Panel title="What should happen with it?">
              {hint && <Hint of={hint} name={shortName(book!.name)} />}
              {compare && (
                <div className="-mx-5 mb-5">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{said.reference}</TableHead>
                        <TableHead className="text-right">Recorded</TableHead>
                        <TableHead className="text-right">This email</TableHead>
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
                replace={
                  !!had &&
                  readAlert({ from: e.sender, subject: e.subject, html: e.html, body: e.body }).result === "alert"
                }
                known={{
                  accountId: account?.id ?? null,
                  kind: said.kind,
                  amount: !!said.amount && e.reason !== "amount",
                  occurredAt: said.occurredAt && forInput(said.occurredAt),
                  reference: !!said.reference,
                  about: !!said.about,
                }}
                accounts={books.flatMap((b) =>
                  b.accounts.map((a) => ({ id: a.id, label: `${b.name}, ${bankName(a.bank)} ••${a.last4}` })),
                )}
                companies={books.map((b) => ({ id: b.id, name: b.name }))}
                unknown={{ bank: said.bank, last4: said.last4, openedOn: books[0]?.openedOn ?? "2026-12-21" }}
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
                    ? "The bank refused this payment, so no money moved. It is kept as an alert and counted in no total."
                    : "It does not count in any figure."}
                </p>
              )}
              {e.settledAt && (
                <>
                  <p className="mt-3 [overflow-wrap:anywhere]">“{e.settledWhy}”</p>
                  <p className="mb-4 text-meta text-muted-foreground">
                    {e.settledBy ?? "Someone"}, {moment(e.settledAt)}
                  </p>
                  {e.reason && !(e.reason === "conflict" && e.result === "posted") && <Undo id={e.id} />}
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
