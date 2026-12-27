"use client";
import { useState } from "react";
import { BANKS } from "@/lib/banks";
import { saveAccount } from "@/server/actions";
import { ActionForm, Pair, TextField } from "./form";

/** Tells the app about a bank account, for a company that is here or a new one. */
export function AccountForm({
  companies,
  bank,
  last4,
  openedOn,
}: {
  companies: { id: string; name: string }[];
  bank?: string | null;
  last4?: string | null;
  openedOn: string;
}) {
  const [company, setCompany] = useState(companies.length ? "" : "new");
  return (
    <ActionForm action={saveAccount.bind(null, null)} submit="Add the account" icon="plus">
      <TextField
        as="select"
        label="Whose account is it?"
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
      {company === "new" && <TextField label="Company name" name="companyName" maxLength={120} />}
      <Pair>
        <TextField as="select" label="Bank" name="bank" defaultValue={bank ?? ""}>
          <option value="" disabled>
            Choose a bank
          </option>
          {BANKS.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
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
      <Pair>
        <TextField label="Opening balance" name="opening" amount />
        <TextField label="At the start of" name="openedOn" type="date" defaultValue={openedOn} />
      </Pair>
      {company === "new" && (
        <Pair>
          <TextField label="Minimum balance" name="floor" amount hint="Alert below this" />
          <TextField label="Largest single payment" name="large" amount hint="Alert above this" />
        </Pair>
      )}
    </ActionForm>
  );
}
