"use client";
import { useState } from "react";
import { fillInHeld, replaceWithThis, setHeldAside, undoHeld } from "@/server/actions";
import type { Direction } from "@/lib/money";
import { AccountForm } from "./account-form";
import { ActionForm, Pair, TextField } from "./form";
import { Icon, type IconName } from "./icons";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";

const Why = () => (
  <TextField
    as="textarea"
    label="How do you know?"
    name="why"
    maxLength={1000}
    hint="For example: checked the bank statement. It is kept with the record."
  />
);
function SetAside({ id, submit }: { id: string; submit: string }) {
  return (
    <ActionForm action={setHeldAside.bind(null, id)} submit={submit} icon="check">
      <Why />
    </ActionForm>
  );
}

export type Known = {
  accountId: string | null;
  kind: Direction | null;
  /** Already there, so nobody is asked for it. */ amount: boolean;
  occurredAt: string | null;
  reference: boolean;
  about: boolean;
  /** Whether the bank leaves it open that the money moved, or says that it did not. */ outcome:
    "open" | "failed" | null;
};
function FillIn({ id, known, accounts }: { id: string; known: Known; accounts: { id: string; label: string }[] }) {
  return (
    <ActionForm action={fillInHeld.bind(null, id)} submit="Record it" icon="check">
      {known.outcome && (
        <TextField
          as="select"
          label="Did the money move?"
          name="outcome"
          defaultValue={known.outcome === "failed" ? "failed" : ""}
          hint="A failed payment changes no figure. It is kept as a risk alert"
        >
          <option value="" disabled>
            Choose one
          </option>
          <option value="moved">Yes, it went through</option>
          <option value="failed">No, it failed</option>
        </TextField>
      )}
      {known.accountId ? (
        <input type="hidden" name="accountId" value={known.accountId} />
      ) : (
        <TextField as="select" label="Bank account" name="accountId" defaultValue="">
          <option value="" disabled>
            Choose an account
          </option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </TextField>
      )}
      {(!known.kind || !known.amount) && (
        <Pair>
          {!known.amount && <TextField label="Amount" name="amount" amount />}
          {!known.kind && (
            <TextField as="select" label="Type" name="kind" defaultValue="">
              <option value="" disabled>
                Choose one
              </option>
              <option value="credit">Credit, money in</option>
              <option value="debit">Debit, money out</option>
            </TextField>
          )}
        </Pair>
      )}
      {known.kind && <input type="hidden" name="kind" value={known.kind} />}
      {known.occurredAt ? (
        <input type="hidden" name="occurredAt" value={known.occurredAt} />
      ) : (
        <TextField label="Date and time" name="occurredAt" type="datetime-local" hint="West Africa Time" />
      )}
      {!known.reference && (
        <TextField
          label="Reference"
          name="reference"
          autoComplete="off"
          hint="The bank’s own one. If it gave none, make one up that no other payment has"
        />
      )}
      {!known.about && (
        <TextField
          label="Description"
          name="about"
          maxLength={300}
          hint="Who or what it was for. You can leave this empty"
        />
      )}
      <Why />
    </ActionForm>
  );
}

type Choice = { id: string; label: string; icon: IconName; form: React.ReactNode };
/** What to do with an email that waits. One choice at a time, each with only the questions it needs. */
export function Decide({
  id,
  reason,
  replace,
  known,
  accounts,
  companies,
  banks,
  unknown,
}: {
  id: string;
  reason: string;
  /** Whether this email could take the place of what is recorded. */ replace: boolean;
  known: Known;
  accounts: { id: string; label: string }[];
  companies: { id: string; name: string }[];
  banks: string[];
  /** For an account nobody has added yet. */ unknown: { bank: string | null; last4: string | null; openedOn: string };
}) {
  const aside: Choice = {
      id: "aside",
      label: "Set it aside",
      icon: "close",
      form: <SetAside id={id} submit="Set it aside" />,
    },
    choices: Choice[] =
      reason === "conflict" && replace
        ? [
            {
              id: "keep",
              label: "Keep what is recorded",
              icon: "check",
              form: <SetAside id={id} submit="Keep what is recorded" />,
            },
            {
              id: "use",
              label: "Use this one",
              icon: "mail",
              form: (
                <ActionForm action={replaceWithThis.bind(null, id)} submit="Use this one instead" icon="check">
                  <Why />
                </ActionForm>
              ),
            },
          ]
        : reason === "account"
          ? [
              {
                id: "add",
                label: "Add the account",
                icon: "plus",
                form: <AccountForm companies={companies} banks={banks} {...unknown} />,
              },
              aside,
            ]
          : reason === "early" || reason === "conflict"
            ? [aside]
            : [
                {
                  id: "fill",
                  // With every part there, all it needs is somebody who says that it is real, or how it ended.
                  ...(known.accountId && known.kind && known.amount && known.occurredAt && known.reference
                    ? { label: reason === "status" ? "Say how it ended" : "It is real", icon: "check" as const }
                    : { label: "Fill it in", icon: "edit" as const }),
                  form: <FillIn id={id} known={known} accounts={accounts} />,
                },
                aside,
              ],
    [on, setOn] = useState(choices[0].id);
  return (
    <div className="grid gap-5">
      {choices.length > 1 && (
        <ToggleGroup
          type="single"
          variant="outline"
          spacing={0}
          value={on}
          onValueChange={(x) => x && setOn(x)}
          aria-label="What to do with this notification"
          className="w-full"
        >
          {choices.map((c) => (
            <ToggleGroupItem key={c.id} value={c.id} className="h-10 flex-1">
              <Icon name={c.icon} size={16} />
              {c.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}
      <div key={on}>{choices.find((c) => c.id === on)!.form}</div>
    </div>
  );
}
export const Undo = ({ id }: { id: string }) => (
  <ActionForm action={undoHeld.bind(null, id)} submit="Undo this decision" icon="undo" look="outline" />
);
