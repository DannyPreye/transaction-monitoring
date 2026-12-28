"use client";
import { useState } from "react";
import { resetPassword, savePerson, turnAccess } from "@/server/actions";
import type { Handover } from "@/server/people";
import { Confirm } from "./confirm";
import { ActionForm, TextField, useProblem } from "./form";
import { Icon } from "./icons";
import { Alert, AlertDescription, AlertTitle } from "./ui/alert";
import { Button } from "./ui/button";

/** A password that somebody else made, shown this once. */
function HandOver({ of }: { of: Handover }) {
  const [copied, setCopied] = useState(false),
    copy = async () => {
      await navigator.clipboard.writeText(
        `Sign in at ${location.origin}/login\nEmail: ${of.email}\nPassword: ${of.password}\nYou choose your own password when you sign in.`,
      );
      setCopied(true);
    };
  return (
    <div className="grid gap-5">
      <Alert variant="good" role="status">
        <Icon name="check" />
        <AlertTitle>{of.name} can sign in now</AlertTitle>
        <AlertDescription>
          Give them this password yourself. It is shown only this once, and they choose their own when they sign in.
        </AlertDescription>
      </Alert>
      <dl className="grid gap-3 rounded-lg border bg-muted px-4 py-3.5">
        <div>
          <dt className="text-meta text-muted-foreground">Email</dt>
          <dd className="font-semibold [overflow-wrap:anywhere]">{of.email}</dd>
        </div>
        <div>
          <dt className="text-meta text-muted-foreground">One-time password</dt>
          <dd className="code text-lg [overflow-wrap:anywhere]">{of.password}</dd>
        </div>
      </dl>
      <Button type="button" variant="outline" className="justify-self-start" onClick={copy}>
        <Icon name={copied ? "check" : "copy"} />
        <span aria-live="polite">{copied ? "Copied" : "Copy a message for them"}</span>
      </Button>
    </div>
  );
}

type Company = { id: string; name: string };
export type PersonHere = {
  id: string;
  name: string;
  email: string;
  role: "lead" | "analyst";
  companies: Company[];
  off: boolean;
  /** Has not chosen a password yet. */ waiting: boolean;
};
const ROLES = [
  ["analyst", "Analyst", "Sees only the companies you tick. Reads, resolves alerts, records observations and asks AI."],
  [
    "lead",
    "Monitoring lead",
    "Sees every company. Also imports, reviews, and changes companies, thresholds and people.",
  ],
] as const;

function CompanyTicks({ companies, on }: { companies: Company[]; on: string[] }) {
  const [bad, fixed] = useProblem("companies");
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 font-medium">Companies they may see</legend>
      {companies.map((c) => (
        <label key={c.id} className="flex min-h-9 cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            name="companies"
            value={c.id}
            defaultChecked={on.includes(c.id)}
            onChange={fixed}
            className="size-5 shrink-0 accent-water"
          />
          <span className="min-w-0 [overflow-wrap:anywhere]">{c.name}</span>
        </label>
      ))}
      {bad && <p className="text-sm font-medium text-destructive">{bad}</p>}
    </fieldset>
  );
}

/** Adds somebody, or changes who they are and what they may see. */
export function PersonForm({ person, companies, you }: { person?: PersonHere; companies: Company[]; you?: boolean }) {
  const [made, setMade] = useState<Handover>(),
    [role, setRole] = useState<"lead" | "analyst">(person?.role ?? "analyst");
  if (made) return <HandOver of={made} />;
  return (
    <ActionForm
      action={savePerson.bind(null, person?.id ?? null)}
      submit={person ? "Save" : "Add this person"}
      icon={person ? "check" : "plus"}
      inline={!person}
      onDone={(s) => s.handover && setMade(s.handover)}
    >
      <TextField label="Name" name="name" defaultValue={person?.name} maxLength={120} autoComplete="off" />
      <TextField
        label="Work email"
        name="email"
        type="email"
        defaultValue={person?.email}
        autoComplete="off"
        hint="They sign in with it"
      />
      {you ? (
        <input type="hidden" name="role" value={person?.role} />
      ) : (
        <fieldset className="grid gap-2.5">
          <legend className="mb-2 font-medium">What they may do</legend>
          {ROLES.map(([value, label, text]) => (
            <label
              key={value}
              className="flex cursor-pointer items-start gap-3 rounded-lg border border-line-strong px-3.5 py-3 has-checked:border-water has-checked:bg-accent"
            >
              <input
                type="radio"
                name="role"
                value={value}
                checked={role === value}
                onChange={() => setRole(value)}
                className="mt-0.5 size-4.5 shrink-0 accent-water"
              />
              <span>
                <span className="block font-semibold">{label}</span>
                <span className="block text-meta text-muted-foreground">{text}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {role === "analyst" &&
        !you &&
        (companies.length ? (
          <CompanyTicks companies={companies} on={person?.companies.map((c) => c.id) ?? []} />
        ) : (
          <p className="text-muted-foreground">
            There are no companies yet. Add one, then come back to say who may see it.
          </p>
        ))}
    </ActionForm>
  );
}

/** For someone who forgot their password, or who should not be here any more. */
export function PersonAccess({ person: p }: { person: PersonHere }) {
  const [made, setMade] = useState<Handover>();
  if (made) return <HandOver of={made} />;
  return (
    <div className="grid gap-6">
      {!p.off && (
        <section>
          <h3 className="font-semibold">Forgot their password?</h3>
          <p className="mt-1 mb-3 text-muted-foreground">
            This makes a new one-time password and signs {p.name} out everywhere.
          </p>
          <ActionForm
            action={resetPassword.bind(null, p.id)}
            submit="Make a new password"
            look="outline"
            icon="shield"
            inline
            onDone={(s) => s.handover && setMade(s.handover)}
          />
        </section>
      )}
      <section>
        <h3 className="font-semibold">{p.off ? "Access is off" : "Should not have access any more?"}</h3>
        <p className="mt-1 mb-3 text-muted-foreground">
          {p.off
            ? "They cannot sign in. What they recorded is still here."
            : "They are signed out at once and cannot sign in. What they recorded stays, and you can turn it on again."}
        </p>
        {p.off ? (
          <ActionForm action={turnAccess.bind(null, p.id, true)} submit="Turn access on" icon="check" />
        ) : (
          <Confirm
            label="Turn access off"
            icon="ban"
            title={`Turn off the access of ${p.name}?`}
            text="They are signed out at once, on every device."
            yes="Yes, turn it off"
            action={turnAccess.bind(null, p.id, false)}
          />
        )}
      </section>
    </div>
  );
}
