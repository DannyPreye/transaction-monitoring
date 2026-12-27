"use client";
import { unstable_isUnrecognizedActionError, unstable_rethrow } from "next/navigation";
import { createContext, startTransition, useActionState, useContext, useEffect, useId, useRef, useState } from "react";
import { nairaShort, parseAmount } from "@/lib/money";
import type { FormState } from "@/server/form-state";
import { useDrawer } from "./drawer";
import { Icon, type IconName } from "./icons";
import { toast } from "./toaster";

const inRed = (n: number) => `Check the ${n === 1 ? "answer" : `${n} answers`} marked in red.`;
/** "50000000" becomes "₦50m", so a missing or extra zero is easy to spot. */
function echoOf(typed: string) {
  const a = parseAmount(typed);
  return a.ok && a.kobo >= 100_000 ? nairaShort(a.kobo) : null;
}
/** Adds commas once someone leaves the field. Anything that is not an amount is left as typed. */
function grouped(typed: string) {
  const a = parseAmount(typed);
  return a.ok ? (a.kobo / 100).toLocaleString("en-US", { maximumFractionDigits: 2 }) : typed;
}

export type Action = (s: FormState, f: FormData) => Promise<FormState>;
type Found = Record<string, string>;
const NONE: Found = {};
const Left = createContext<{ left: Found; started: boolean; fixed: (name: string) => void }>({
  left: NONE,
  started: false,
  fixed: () => {},
});

/** What is wrong with each answer, by name. Every field shows its own problem until that answer is edited. */
export function Problems({ of = NONE, children }: { of?: Found; children: React.ReactNode }) {
  const [edited, setEdited] = useState({ of, names: [] as string[] }),
    names = edited.of === of ? edited.names : [];
  const left = Object.fromEntries(Object.entries(of).filter(([name]) => !names.includes(name)));
  return (
    <Left value={{ left, started: names.length > 0, fixed: (name) => setEdited({ of, names: [...names, name] }) }}>
      {children}
    </Left>
  );
}
/** One field's problem, and what to call when its answer is edited. */
export function useProblem(name: string) {
  const { left, fixed } = useContext(Left),
    bad = left[name];
  return [
    bad,
    () => {
      if (bad) fixed(name);
    },
  ] as const;
}

/** Why no answer came back, for someone whose text is still in the form. */
const unanswered = (e: unknown) =>
  unstable_isUnrecognizedActionError(e)
    ? "The app was updated while this page was open. Copy what you typed, then reload the page."
    : navigator.onLine
      ? "The connection dropped before an answer came back. What you typed is still here. Check whether it went through before you try again."
      : "You are offline, so nothing was sent. What you typed is still here. Try again when you are connected.";

/** Sends a form without losing what was typed, then says what happened. */
export function useSend(
  action: Action,
  {
    form,
    reset,
    inline,
    onDone,
  }: {
    form: React.RefObject<HTMLFormElement | null>;
    reset?: boolean;
    inline?: boolean;
    onDone?: (s: FormState) => void;
  },
) {
  const [state, run, pending] = useActionState(async (before: FormState, data: FormData) => {
    let now: FormState;
    try {
      now = await action(before, data);
    } catch (e) {
      // Moving to another page arrives here too, and Next deals with that.
      unstable_rethrow(e);
      return { error: unanswered(e), n: Date.now() };
    }
    // Said here and not after drawing, because saving can take this form off the page.
    if (now.done && !inline) toast(now.done);
    return now;
  }, {});
  const from = useRef<Element | null>(null),
    close = useDrawer(),
    handled = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!state.n || handled.current === state.n) return;
    handled.current = state.n;
    if (state.done) {
      if (reset) form.current?.reset();
      if (!inline) close?.();
      onDone?.(state);
      return;
    }
    // Anyone who has already moved on to another field is left there.
    const at = document.activeElement;
    if (at !== from.current && at !== document.body) return;
    const root = form.current?.closest("dialog, main") ?? form.current;
    (
      root?.querySelector<HTMLElement>("[aria-invalid=true]") ?? root?.querySelector<HTMLElement>("[role=alert]")
    )?.focus();
  }, [state, reset, inline, onDone, close, form]);
  const send = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    from.current = document.activeElement;
    const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    startTransition(() => run(data));
  };
  return { state, send, pending };
}

/** Says how it went. With nothing wrong, it shows what is inside it. */
export function Say({ state, inline, children }: { state: FormState; inline?: boolean; children?: React.ReactNode }) {
  const { left, started } = useContext(Left),
    n = Object.keys(left).length;
  const error = state.fields && started ? n > 0 && inRed(n) : state.error;
  return (
    <>
      {/* It counts down while answers are corrected, without interrupting a screen reader each time. */}
      {error ? (
        <p role={started ? undefined : "alert"} tabIndex={-1} className="say bad">
          <Icon name="alert" size={18} className="mt-0.5" />
          {error}
        </p>
      ) : (
        children
      )}
      {state.done && inline && (
        <p role="status" className="say">
          <Icon name="check" size={18} className="mt-0.5" />
          {state.done}
        </p>
      )}
    </>
  );
}

type FormProps = {
  action: Action;
  submit: string;
  icon?: IconName;
  /** Extra button classes: "second", "small", "risky". */
  look?: string;
  reset?: boolean;
  /** Shows the result in the form instead of in the corner. For pages outside the dashboard. */
  inline?: boolean;
  /** Fills the width with the button, for short forms on their own page. */
  wide?: boolean;
  className?: string;
  onDone?: (s: FormState) => void;
  children?: React.ReactNode;
};
export function ActionForm({
  action,
  submit,
  icon,
  look = "",
  reset,
  inline,
  wide,
  className = "form",
  onDone,
  children,
}: FormProps) {
  const form = useRef<HTMLFormElement>(null),
    { state, send, pending } = useSend(action, { form, reset, inline, onDone });
  return (
    <Problems of={state.fields}>
      <form ref={form} className={className} noValidate onSubmit={send}>
        {children}
        <Say state={state} inline={inline} />
        <button className={`btn ${look} ${wide ? "w-full" : "justify-self-start"}`} disabled={pending}>
          {icon && <Icon name={icon} size={18} />}
          {pending ? "Working…" : submit}
        </button>
      </form>
    </Problems>
  );
}

/** A set of radio buttons, with its problem shown like any other field. */
export function Choices({ label, name, children }: { label: string; name: string; children: React.ReactNode }) {
  const [bad, fixed] = useProblem(name),
    note = useId();
  return (
    <fieldset
      role="radiogroup"
      onChange={fixed}
      aria-label={label}
      aria-invalid={bad ? true : undefined}
      aria-describedby={bad ? note : undefined}
      tabIndex={bad ? -1 : undefined}
      className="field !gap-3 outline-none"
    >
      {children}
      {bad && (
        <span id={note} className="bad">
          {bad}
        </span>
      )}
    </fieldset>
  );
}

type FieldProps = {
  label: string;
  name: string;
  hint?: React.ReactNode;
  /** Where to look for this field's problem, when its name repeats. */
  problem?: string;
  /** For naira. Repeats what was typed the short way, such as ₦50m, so extra zeros stand out. */
  amount?: boolean;
  wide?: boolean;
  rows?: number;
  as?: "input" | "textarea" | "select";
  children?: React.ReactNode;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "children">;

export function Field({
  label,
  name,
  hint,
  problem,
  amount,
  wide,
  as: Tag = "input",
  children,
  onChange,
  onBlur,
  ...rest
}: FieldProps) {
  const [bad, fixed] = useProblem(problem ?? name),
    id = useId(),
    note = `${id}-note`,
    secret = rest.type === "password";
  const [shown, setShown] = useState(false),
    [typed, setTyped] = useState(String(rest.value ?? rest.defaultValue ?? ""));
  const Any = Tag as React.ElementType,
    echo = amount && echoOf(rest.value !== undefined ? String(rest.value) : typed),
    help = echo || hint;
  const control = (
    <Any
      id={id}
      name={name}
      className="box"
      aria-invalid={bad ? true : undefined}
      aria-describedby={bad || help ? note : undefined}
      {...rest}
      onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
        fixed();
        if (amount) setTyped(e.target.value);
        onChange?.(e);
      }}
      onBlur={(e: React.FocusEvent<HTMLInputElement>) => {
        if (amount && rest.value === undefined) e.target.value = grouped(e.target.value);
        onBlur?.(e);
      }}
      {...(secret
        ? { type: shown ? "text" : "password", autoCapitalize: "none", autoCorrect: "off", spellCheck: false }
        : {})}
    >
      {Tag === "input" ? undefined : children}
    </Any>
  );
  return (
    <div className={`field ${wide ? "wide" : ""}`}>
      <label htmlFor={id}>{label}</label>
      {secret ? (
        <div className="secret">
          {control}
          <button
            type="button"
            aria-controls={id}
            aria-label={`${shown ? "Hide" : "Show"} ${label.toLowerCase()}`}
            title={shown ? "Hide" : "Show"}
            onClick={() => setShown(!shown)}
          >
            <Icon name={shown ? "eye" : "hidden"} size={22} />
          </button>
        </div>
      ) : (
        control
      )}
      {bad ? (
        <span id={note} className="bad">
          {bad}
        </span>
      ) : help ? (
        <span id={note} className="hint">
          {help}
        </span>
      ) : null}
    </div>
  );
}
