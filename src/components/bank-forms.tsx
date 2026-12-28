"use client";
import { saveAddress, saveBank, savePortfolio, stopTrusting } from "@/server/actions";
import { Confirm } from "./confirm";
import { ActionForm, TextField } from "./form";

const Address = () => (
  <TextField
    label="Address its alerts come from"
    name="address"
    autoComplete="off"
    autoCapitalize="none"
    spellCheck={false}
    hint="Such as alerts@bank.com. Every address at bank.com is then trusted"
  />
);
/** A bank that is new here, with the address it writes from. */
export const NewBankForm = () => (
  <ActionForm action={saveAddress} submit="Add the bank" icon="plus">
    <TextField label="Name of the bank" name="bank" maxLength={80} autoComplete="off" />
    <Address />
  </ActionForm>
);

/** Corrects a bank: its name, the addresses it writes from, and whether its notifications have references. */
export function BankForm({ name, domains, noRefs }: { name: string; domains: string[]; noRefs: boolean }) {
  return (
    <div className="grid gap-7">
      <ActionForm action={saveBank.bind(null, name)} submit="Save" icon="check">
        <TextField
          label="Name of the bank"
          name="name"
          defaultValue={name}
          maxLength={80}
          autoComplete="off"
          hint="It changes everywhere. Statements that use the older name still work"
        />
        {domains.length > 0 && (
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              name="noRefs"
              value="yes"
              defaultChecked={noRefs}
              className="mt-0.5 size-5 shrink-0 accent-water"
            />
            <span>
              <span className="font-medium">Its emails never give a reference</span>
              <span className="block text-meta text-muted-foreground">
                The app then makes one for each payment from its account, time, amount and balance.
              </span>
            </span>
          </label>
        )}
      </ActionForm>
      <section className="grid gap-3 border-t pt-6">
        <h3 className="font-semibold">Addresses it writes from</h3>
        {domains.length ? (
          <ul className="grid gap-2">
            {domains.map((d) => (
              <li key={d} className="flex flex-wrap items-center justify-between gap-3">
                <span className="[overflow-wrap:anywhere]">{d}</span>
                <Confirm
                  label="Remove"
                  size="sm"
                  title={`Stop trusting ${d}?`}
                  text={`New emails from it wait for a person instead of counting as ${name}’s. What is recorded stays.`}
                  yes="Yes, stop trusting it"
                  action={stopTrusting.bind(null, d)}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">
            None yet, so an email that says it is from {name} waits for a person. Statements need no address.
          </p>
        )}
        <ActionForm action={saveAddress} submit="Add this address" look="outline" className="mt-2 grid gap-4">
          <input type="hidden" name="bank" value={name} />
          <Address />
        </ActionForm>
      </section>
    </div>
  );
}

/** What the portfolio is called and, for the organisation's own, the address its people write from. */
export const PortfolioForm = ({ name, domain }: { name: string; domain: string | null }) => (
  <ActionForm action={savePortfolio} submit="Save" look="outline">
    <TextField label="Name of the portfolio" name="name" defaultValue={name} maxLength={60} autoComplete="off" />
    {domain !== null && (
      <TextField
        label="Your organisation’s email address"
        name="domain"
        defaultValue={domain}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        hint="The part after the @. A bank alert that a colleague forwards from here is accepted. From anywhere else it waits for a person"
      />
    )}
  </ActionForm>
);
