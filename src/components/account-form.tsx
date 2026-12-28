"use client";
import { useRef, useState } from "react";
import { saveAccount, saveCompany } from "@/server/actions";
import { ActionForm, Pair, TextField } from "./form";
import { Icon } from "./icons";
import { Button } from "./ui/button";

/** Which bank an account is at: one that is here, or a new one. */
function BankFields({
  banks,
  bank,
  last4,
  of = "",
  first,
}: {
  banks: string[];
  bank?: string | null;
  last4?: string | null;
  /** Goes before every name, in a form with several accounts. */ of?: string;
  /** Puts the cursor in it, for an account that was just added to the form. */ first?: boolean;
}) {
  const [at, setAt] = useState(bank ?? (banks.length ? "" : "new"));
  return (
    <>
      <Pair>
        {banks.length ? (
          <TextField
            as="select"
            label="Bank"
            name={`${of}bank`}
            value={at}
            onChange={(e) => setAt(e.target.value)}
            autoFocus={first}
          >
            <option value="" disabled>
              Choose a bank
            </option>
            {banks.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
            <option value="new">Another bank</option>
          </TextField>
        ) : (
          <TextField label="Bank" name={`${of}bankName`} maxLength={80} autoComplete="off" autoFocus={first} />
        )}
        <TextField
          label="Last four digits of the account"
          name={`${of}last4`}
          defaultValue={last4 ?? ""}
          inputMode="numeric"
          maxLength={4}
          autoComplete="off"
        />
      </Pair>
      {!banks.length && <input type="hidden" name={`${of}bank`} value="new" />}
      {at === "new" && (
        <Pair>
          {banks.length > 0 && (
            <TextField label="Name of the bank" name={`${of}bankName`} maxLength={80} autoComplete="off" />
          )}
          <TextField
            label="Address its alerts come from (optional)"
            name={`${of}bankFrom`}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            hint="Such as alerts@bank.com. If you leave it empty, the app asks when the first email comes in"
          />
        </Pair>
      )}
    </>
  );
}
const StartFields = ({ openedOn, of = "" }: { openedOn?: string; of?: string }) => (
  <Pair>
    <TextField label="Opening balance" name={`${of}opening`} amount />
    <TextField
      label="At the start of"
      name={`${of}openedOn`}
      type="date"
      defaultValue={openedOn}
      hint="The first day you will load. Payments before it are not counted"
    />
  </Pair>
);
const LimitFields = ({ several }: { several?: boolean }) => (
  <Pair>
    <TextField
      label="Minimum liquidity threshold"
      name="floor"
      amount
      hint={`Alert when ${several ? "all its accounts together are" : "the balance is"} below this. Leave it empty for none`}
    />
    <TextField
      label="Large outgoing transfer threshold"
      name="large"
      amount
      hint="Alert when one transfer is above this. Leave it empty for none"
    />
  </Pair>
);
const Part = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="grid gap-5 border-t pt-5 first-of-type:border-t-0 first-of-type:pt-0">
    <h2>{title}</h2>
    {children}
  </section>
);

/** A new company with every bank account it has, and its thresholds. What opens next is where its data is loaded. */
export function CompanyForm({ banks }: { banks: string[] }) {
  // An account keeps its number when another is taken out, so what was typed stays with it.
  const [accounts, setAccounts] = useState([{ n: 0, openedOn: "" }]),
    next = useRef(1),
    add = useRef<HTMLButtonElement>(null),
    several = accounts.length > 1;
  return (
    <ActionForm action={saveCompany} submit="Add the company" icon="plus" size="lg" className="grid gap-6">
      <Part title="The company">
        <TextField label="Company name" name="companyName" maxLength={120} autoComplete="off" />
      </Part>
      <Part title={several ? "Its bank accounts" : "Its bank account"}>
        {accounts.map(({ n, openedOn }, i) => (
          <div
            key={n}
            role={several ? "group" : undefined}
            aria-labelledby={several ? `account-${n}` : undefined}
            className={`grid gap-5 ${several ? "rounded-xl border px-5 pt-3 pb-5 max-sm:px-4" : ""}`}
          >
            {several && (
              <div className="flex items-center justify-between gap-4">
                <h3 id={`account-${n}`}>Bank account {i + 1}</h3>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="-mr-3"
                  aria-label={`Take out bank account ${i + 1}`}
                  onClick={() => {
                    setAccounts(accounts.filter((a) => a.n !== n));
                    add.current?.focus();
                  }}
                >
                  <Icon name="close" size={16} />
                  Take it out
                </Button>
              </div>
            )}
            <BankFields banks={banks} of={`accounts.${n}.`} first={n > 0} />
            <StartFields of={`accounts.${n}.`} openedOn={openedOn} />
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button
            ref={add}
            type="button"
            variant="outline"
            onClick={(e) => {
              // Accounts of one company mostly start on one day.
              const day = e.currentTarget.form?.elements.namedItem(`accounts.${accounts[0].n}.openedOn`);
              setAccounts([
                ...accounts,
                { n: next.current++, openedOn: day instanceof HTMLInputElement ? day.value : "" },
              ]);
            }}
          >
            <Icon name="plus" />
            Add another bank account
          </Button>
          <span className="text-meta text-muted-foreground">If it has more, at the same bank or at another one</span>
        </div>
      </Part>
      <Part title="When to raise an alert">
        <LimitFields several={several} />
      </Part>
    </ActionForm>
  );
}

/** Tells the app about one more bank account, for a company that is here or for a new one. */
export function AccountForm({
  companies,
  company: only,
  banks,
  bank,
  last4,
  openedOn,
}: {
  companies: { id: string; name: string }[];
  /** Set when it is clear whose account it is. */ company?: string;
  /** The banks this portfolio knows, by name. */ banks: string[];
  bank?: string | null;
  last4?: string | null;
  openedOn?: string;
}) {
  const [company, setCompany] = useState(only ?? (companies.length ? "" : "new"));
  return (
    <ActionForm action={saveAccount} submit="Add the account" icon="plus">
      {only ? (
        <input type="hidden" name="companyId" value={only} />
      ) : (
        <TextField
          as="select"
          label="Portfolio company"
          name="companyId"
          value={company}
          onChange={(e) => setCompany(e.target.value)}
        >
          <option value="" disabled>
            Choose a company
          </option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
          <option value="new">A new company</option>
        </TextField>
      )}
      {company === "new" && <TextField label="Company name" name="companyName" maxLength={120} autoComplete="off" />}
      <BankFields banks={banks} bank={bank} last4={last4} />
      <StartFields openedOn={openedOn} />
      {company === "new" && <LimitFields />}
    </ActionForm>
  );
}
