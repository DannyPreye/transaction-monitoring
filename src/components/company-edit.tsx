"use client";
import { removeOneAccount, removeOneCompany, saveAccountStart, saveCompanyName } from "@/server/actions";
import { Confirm } from "./confirm";
import { ActionForm, Pair, TextField } from "./form";

export const NameForm = ({ id, name }: { id: string; name: string }) => (
  <ActionForm action={saveCompanyName.bind(null, id)} submit="Save the name" look="outline">
    <TextField label="Company name" name="name" defaultValue={name} maxLength={120} autoComplete="off" />
  </ActionForm>
);

/** Corrects where an account starts from. */
export const StartForm = ({
  id,
  opening,
  openedOn,
  hint,
}: {
  id: string;
  /** In naira, as it is typed. */ opening: string;
  openedOn: string;
  hint?: string;
}) => (
  <ActionForm action={saveAccountStart.bind(null, id)} submit="Save the opening balance" look="outline">
    <Pair>
      <TextField label="Opening balance" name="opening" amount defaultValue={opening} hint={hint} steady={!!hint} />
      <TextField
        label="At the start of"
        name="openedOn"
        type="date"
        defaultValue={openedOn}
        hint="Payments before this day are not counted"
      />
    </Pair>
  </ActionForm>
);

export const RemoveAccount = ({ id, name }: { id: string; name: string }) => (
  <Confirm
    label="Remove this account"
    variant="ghost"
    className="text-risk hover:text-risk"
    title={`Remove ${name}?`}
    text="Its transactions, the emails they came from and their alerts are deleted for good. Loading its files again brings the transactions back, but not what people wrote."
    yes="Yes, remove it"
    action={removeOneAccount.bind(null, id)}
  />
);
export const RemoveCompany = ({ id, name }: { id: string; name: string }) => (
  <Confirm
    label="Remove this company"
    title={`Remove ${name}?`}
    text="Its bank accounts, transactions, alerts, observations and actions, and the emails they came from, are deleted for good. Other companies stay as they are."
    yes="Yes, remove it"
    action={removeOneCompany.bind(null, id)}
  />
);
