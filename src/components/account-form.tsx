"use client";
import { useState } from "react";
import { saveAccount } from "@/server/actions";
import { ActionForm, Pair, TextField } from "./form";

/** Which bank an account is at: one that is here, or a new one. */
function BankFields({ banks, bank, last4 }: { banks: string[]; bank?: string | null; last4?: string | null }) {
  const [at, setAt] = useState(bank ?? (banks.length ? "" : "new"));
  return (
    <>
      <Pair>
        {banks.length ? (
          <TextField as="select" label="Bank" name="bank" value={at} onChange={(e) => setAt(e.target.value)}>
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
          <TextField label="Bank" name="bankName" maxLength={80} autoComplete="off" />
        )}
        <TextField
          label="Last four digits of the account"
          name="last4"
          defaultValue={last4 ?? ""}
          inputMode="numeric"
          maxLength={4}
          autoComplete="off"
        />
      </Pair>
      {!banks.length && <input type="hidden" name="bank" value="new" />}
      {at === "new" && (
        <Pair>
          {banks.length > 0 && <TextField label="Name of the bank" name="bankName" maxLength={80} autoComplete="off" />}
          <TextField
            label="Address its alerts come from (optional)"
            name="bankFrom"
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
const StartFields = ({ openedOn }: { openedOn?: string }) => (
  <Pair>
    <TextField label="Opening balance" name="opening" amount />
    <TextField
      label="At the start of"
      name="openedOn"
      type="date"
      defaultValue={openedOn}
      hint="The first day you will load. Payments before it are not counted"
    />
  </Pair>
);
const LimitFields = () => (
  <Pair>
    <TextField
      label="Minimum liquidity threshold"
      name="floor"
      amount
      hint="Alert when the balance is below this. Leave it empty for none"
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

/** A new company with its first bank account and its thresholds. What opens next is where its data is loaded. */
export const CompanyForm = ({ banks }: { banks: string[] }) => (
  <ActionForm
    action={saveAccount.bind(null, "company")}
    submit="Add the company"
    icon="plus"
    size="lg"
    className="grid gap-6"
  >
    <input type="hidden" name="companyId" value="new" />
    <Part title="The company">
      <TextField label="Company name" name="companyName" maxLength={120} autoComplete="off" />
    </Part>
    <Part title="Its bank account">
      <BankFields banks={banks} />
      <StartFields />
    </Part>
    <Part title="When to raise an alert">
      <LimitFields />
    </Part>
  </ActionForm>
);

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
    <ActionForm action={saveAccount.bind(null, null)} submit="Add the account" icon="plus">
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
