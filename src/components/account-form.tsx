"use client";
import { useState } from "react";
import { saveAccount } from "@/server/actions";
import { ActionForm, Pair, TextField } from "./form";

/** Tells the app about a bank account, for a company and a bank that are here or for new ones. */
export function AccountForm({
  companies,
  banks,
  bank,
  last4,
  openedOn,
}: {
  companies: { id: string; name: string }[];
  /** The banks this portfolio knows, by name. */ banks: string[];
  bank?: string | null;
  last4?: string | null;
  openedOn: string;
}) {
  const [company, setCompany] = useState(companies.length ? "" : "new"),
    [at, setAt] = useState(bank ?? (banks.length ? "" : "new"));
  return (
    <ActionForm action={saveAccount.bind(null, null)} submit="Add the account" icon="plus">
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
      {company === "new" && <TextField label="Company name" name="companyName" maxLength={120} autoComplete="off" />}
      <Pair>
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
        <TextField
          label="Last four digits"
          name="last4"
          defaultValue={last4 ?? ""}
          inputMode="numeric"
          maxLength={4}
          autoComplete="off"
        />
      </Pair>
      {at === "new" && (
        <Pair>
          <TextField label="Name of the bank" name="bankName" maxLength={80} autoComplete="off" />
          <TextField
            label="Address its emails come from"
            name="bankFrom"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            hint="Such as alerts@bank.com. Leave it empty if you only load tables from this bank"
          />
        </Pair>
      )}
      <Pair>
        <TextField label="Opening balance" name="opening" amount />
        <TextField label="At the start of" name="openedOn" type="date" defaultValue={openedOn} />
      </Pair>
      {company === "new" && (
        <Pair>
          <TextField
            label="Minimum liquidity threshold"
            name="floor"
            amount
            hint="Alert when the balance is below this"
          />
          <TextField
            label="Large outgoing transfer threshold"
            name="large"
            amount
            hint="Alert when one is above this"
          />
        </Pair>
      )}
    </ActionForm>
  );
}
