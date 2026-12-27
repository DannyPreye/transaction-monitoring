import { SetUpForm, type NewAccount } from "@/components/set-up-form";
import { Page } from "@/components/page";
import { BackLink, LinkButton, Nothing, PageHead, Panel } from "@/components/parts";
import { getDb } from "@/db";
import { bankName } from "@/lib/banks";
import { count, naira, type Kobo } from "@/lib/money";
import { dayShort, dayOf } from "@/lib/time";
import { requireLead } from "@/server/auth";
import { missingFrom, type Missing } from "@/server/setup";
import { myBooks } from "@/server/view";

export const metadata = { title: "Set up accounts" };

const typed = (kobo: Kobo | null | undefined) =>
  kobo === null || kobo === undefined || kobo < 0 ? "" : (kobo / 100).toLocaleString("en-US");

/** Says where an opening balance came from, so nobody takes a worked-out one for a known one. */
function openingSays({ listed, worked }: Missing) {
  if (listed?.opening !== null && listed?.opening !== undefined)
    return !worked
      ? "From the list"
      : worked.opening === listed.opening
        ? `From the list. ${worked.fits} of ${worked.given} bank-reported balances agree with it`
        : `From the list. The first bank-reported balance suggests ${naira(worked.opening)} instead`;
  if (!worked) return "The emails give no balance, so take it from a bank statement";
  if (worked.opening < 0)
    return `The first bank-reported balance suggests it was overdrawn by ${naira(-worked.opening)}. Check a statement`;
  return `Worked out from the first bank-reported balance, with ${worked.after}. ${worked.fits} of ${worked.given} agree. Check it against a statement`;
}

export default async function SetUp() {
  const v = await requireLead("/setup"),
    [{ senders, accounts }, books] = await Promise.all([missingFrom(await getDb(), v), myBooks(v)]),
    refused = new Set(senders.filter((s) => s.refused).map((s) => s.domain)),
    // A listed account whose bank has sent nothing cannot be matched to any email yet.
    ready = accounts.filter((a) => (a.bank || a.domain) && !(a.domain && refused.has(a.domain))),
    silent = accounts.filter((a) => !a.bank && !a.domain),
    withList = ready.some((a) => a.listed),
    rows = ready.map((a): NewAccount => {
      const name = a.bank ? bankName(a.bank) : (senders.find((s) => s.domain === a.domain)?.name ?? "");
      return {
        bank: a.bank,
        at: name || a.domain!,
        domain: a.domain,
        last4: a.last4,
        found: a.emails
          ? [
              { label: "Notifications", value: String(a.emails) },
              { label: "Transactions", value: String(a.transactions) },
              { label: "Total inflows", value: naira(a.moneyIn) },
              { label: "Total outflows", value: naira(a.moneyOut) },
              ...(a.first && a.last
                ? [{ label: "Dates", value: `${dayShort(dayOf(a.first))} to ${dayShort(dayOf(a.last))}` }]
                : []),
            ]
          : [{ label: "Notifications", value: "None yet" }],
        company: a.listed?.company ?? "",
        opening: typed(a.listed?.opening ?? a.worked?.opening),
        openingFrom: openingSays(a),
        openedOn: a.listed?.openedOn ?? a.worked?.day ?? (a.first ? dayOf(a.first) : ""),
        floor: typed(a.listed?.floor),
        large: typed(a.listed?.large),
        listed: !!a.listed,
        stray: withList && !a.listed,
        warning: a.twin
          ? `${a.twin.company} has an account ending in the same digits at ${bankName(a.twin.bank)}, and these emails come from another address. Someone may be pretending to be the bank.`
          : null,
        // Beside a list, or in a portfolio that has companies already, a stray account is somebody's decision.
        on: !a.twin && (!!a.listed || !(withList || books.length)),
      };
    });
  return (
    <Page>
      <BackLink href="/import" label="Import notifications" />
      <PageHead
        title={rows.length ? "Set up the accounts in these notifications" : "Set up accounts"}
        sub={
          rows.length > 0 && (
            <span className="block max-w-[78ch]">
              {count(rows.length, "bank account")} in your files {rows.length === 1 ? "is" : "are"} not set up here yet.
              Say which company each one belongs to, and its thresholds. The app never guesses these.
            </span>
          )
        }
      />
      {rows.length || refused.size ? (
        <SetUpForm
          // Drawn afresh when another import changes what is missing.
          key={rows.map((r) => `${r.at}${r.last4}`).join()}
          senders={senders.map((s) => ({ ...s, emails: count(s.emails, "email") }))}
          accounts={rows}
        />
      ) : (
        <Panel>
          <Nothing
            icon="check"
            title="Every account in your files is set up"
            action={
              <LinkButton href="/import" icon="upload">
                Import notifications
              </LinkButton>
            }
          >
            When a file mentions an account that is not here, it shows up on this page.
          </Nothing>
        </Panel>
      )}
      {silent.length > 0 && (
        <p className="mt-4 max-w-[80ch] text-muted-foreground">
          The list also names {silent.map((a) => `${a.listed!.company} (${a.listed!.bank} ••${a.last4})`).join(", ")}.
          No email from {silent.length === 1 ? "that bank" : "those banks"} has come in yet, so{" "}
          {silent.length === 1 ? "it can be added" : "they can be added"} after an import that has some.
        </p>
      )}
    </Page>
  );
}
