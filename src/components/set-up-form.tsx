"use client";
import { useState } from "react";
import { setUpAccounts } from "@/server/actions";
import { ActionForm, TextField } from "./form";
import { Icon } from "./icons";
import { Alert, AlertDescription, AlertTitle } from "./ui/alert";
import { Badge } from "./ui/badge";

export type NewSender = {
  domain: string;
  address: string;
  name: string;
  emails: string;
  refused: string | null;
  /** None of its emails has a reference. */ noRefs: boolean;
  /** The account its emails are about, when that is here already. */ waits: string | null;
};
export type NewAccount = {
  bank: string | null;
  /** As it is written on the page: the bank's name, or its address when it has no name yet. */ at: string;
  domain: string | null;
  last4: string;
  /** What was found in the emails about it. */ found: { label: string; value: string }[];
  company: string;
  opening: string;
  /** Where the opening balance came from. */ openingFrom: string;
  openedOn: string;
  floor: string;
  large: string;
  /** Whether it came with a list of accounts. */ listed: boolean;
  /** Whether there is a list and this one is not on it. */ stray: boolean;
  /** Why to be careful with it. */ warning: string | null;
  /** Whether it starts out ticked. */ on: boolean;
};

/** Every account that the emails mention and nobody has set up. One form for all of them, filled in where it can be. */
export function SetUpForm({ senders, accounts }: { senders: NewSender[]; accounts: NewAccount[] }) {
  const [on, setOn] = useState(accounts.map((a) => a.on)),
    [trusted, setTrusted] = useState<string[]>([]),
    n = on.filter(Boolean).length,
    // A bank is only asked about when an account at it is being added.
    used = (s: NewSender) => accounts.some((a, i) => on[i] && a.domain === s.domain);
  return (
    <ActionForm
      action={setUpAccounts}
      submit={
        n
          ? `Add ${n === 1 ? "this account" : `these ${n} accounts`} and read the notifications`
          : "Confirm and read the notifications"
      }
      first={
        n || trusted.length
          ? undefined
          : accounts.length
            ? "Tick an account to add it. One you leave alone stays out of every figure."
            : "Tick an address to confirm it. Until then its emails stay out of every figure."
      }
      icon="check"
      size="lg"
      className="grid grid-cols-1 gap-4"
    >
      {senders.some((s) => used(s) || s.refused || s.waits) && (
        <section className="rounded-xl border bg-card px-5 py-5 max-sm:px-4">
          <h2>Addresses that are new here</h2>
          <p className="mt-1 text-muted-foreground">
            Only emails from an address you confirm are ever trusted as a bank’s.
          </p>
          <ul className="mt-4 grid grid-cols-1 gap-4 @3xl:grid-cols-2">
            {senders.map(
              (s, i) =>
                (s.refused || used(s) || s.waits) && (
                  <li key={s.domain} className="min-w-0 rounded-lg border bg-muted px-4 py-3.5">
                    <div className="font-semibold [overflow-wrap:anywhere]">{s.address}</div>
                    <div className="mb-3 text-meta text-muted-foreground">{s.emails}</div>
                    {s.refused ? (
                      <p className="flex items-start gap-2 text-risk">
                        <Icon name="ban" className="mt-0.5" />
                        {s.refused}
                      </p>
                    ) : (
                      <>
                        <input type="hidden" name={`senders.${i}.domain`} value={s.domain} />
                        {s.waits ? (
                          <label className="flex cursor-pointer items-start gap-3">
                            <input type="hidden" name={`senders.${i}.name`} value={s.name} />
                            <input
                              type="checkbox"
                              name={`senders.${i}.trust`}
                              value="yes"
                              checked={trusted.includes(s.domain)}
                              onChange={(e) =>
                                setTrusted(
                                  e.target.checked ? [...trusted, s.domain] : trusted.filter((d) => d !== s.domain),
                                )
                              }
                              className="mt-0.5 size-5 shrink-0 accent-water"
                            />
                            <span>
                              <span className="font-semibold">Yes, this is {s.name}’s address</span>
                              <span className="block text-meta text-muted-foreground">
                                It writes about {s.waits}, which is set up here.
                              </span>
                            </span>
                          </label>
                        ) : (
                          <TextField
                            label="Name of the bank"
                            name={`senders.${i}.name`}
                            defaultValue={s.name}
                            maxLength={80}
                            autoComplete="off"
                          />
                        )}
                        {s.noRefs && (
                          <p className="mt-3 text-meta text-muted-foreground">
                            Its emails give no reference for a payment, so the app makes one from the account, time,
                            amount and balance.
                          </p>
                        )}
                      </>
                    )}
                  </li>
                ),
            )}
          </ul>
        </section>
      )}
      {accounts.map((a, i) => {
        const id = `account-${i}`;
        return (
          <section
            key={id}
            aria-labelledby={`${id}-name`}
            className={`rounded-xl border bg-card px-5 py-5 max-sm:px-4 ${on[i] ? "" : "bg-muted"}`}
          >
            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={on[i]}
                  onChange={(e) => setOn(on.map((x, j) => (j === i ? e.target.checked : x)))}
                  className="mt-1 size-5 accent-water"
                />
                <span>
                  <span id={`${id}-name`} className="block text-lg leading-snug font-semibold">
                    {a.at} ••{a.last4}
                  </span>
                  <span className="text-meta text-muted-foreground">Add this account</span>
                </span>
              </label>
              {(a.listed || a.stray) && (
                <Badge variant="plain">
                  <Icon name={a.listed ? "file" : "search"} size={13} />
                  {a.listed
                    ? "Filled in from the list that came with the files"
                    : "Not on the list that came with the files"}
                </Badge>
              )}
            </div>
            <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2.5">
              {a.found.map((f) => (
                <div key={f.label}>
                  <dt className="text-meta text-muted-foreground">{f.label}</dt>
                  <dd className="num font-semibold">{f.value}</dd>
                </div>
              ))}
            </dl>
            {a.warning && (
              <Alert variant="destructive" className="mt-4">
                <Icon name="alert" />
                <AlertTitle>Check this one first</AlertTitle>
                <AlertDescription>{a.warning}</AlertDescription>
              </Alert>
            )}
            {on[i] && (
              <div className="mt-5 grid grid-cols-1 gap-x-5 gap-y-5 border-t pt-5 sm:grid-cols-2 @5xl:grid-cols-3 [&>*]:min-w-0">
                <input type="hidden" name={`accounts.${i}.last4`} value={a.last4} />
                {a.bank && <input type="hidden" name={`accounts.${i}.bank`} value={a.bank} />}
                {a.domain && <input type="hidden" name={`accounts.${i}.domain`} value={a.domain} />}
                <TextField
                  label="Portfolio company"
                  name={`accounts.${i}.company`}
                  defaultValue={a.company}
                  maxLength={120}
                  autoComplete="off"
                  hint="Two accounts with the same company name belong together"
                />
                <TextField
                  label="Opening balance"
                  name={`accounts.${i}.opening`}
                  amount
                  defaultValue={a.opening}
                  hint={a.openingFrom}
                  steady
                />
                <TextField
                  label="At the start of"
                  name={`accounts.${i}.openedOn`}
                  type="date"
                  defaultValue={a.openedOn}
                  hint="Payments before this day are not counted"
                />
                <TextField
                  label="Minimum liquidity threshold"
                  name={`accounts.${i}.floor`}
                  amount
                  defaultValue={a.floor}
                  hint="Alert when the balance is below this. Leave it empty for none"
                />
                <TextField
                  label="Large outgoing transfer threshold"
                  name={`accounts.${i}.large`}
                  amount
                  defaultValue={a.large}
                  hint="Alert when one transfer is above this. Leave it empty for none"
                />
              </div>
            )}
          </section>
        );
      })}
    </ActionForm>
  );
}
