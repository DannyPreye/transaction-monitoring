"use client";
import { unstable_isUnrecognizedActionError, unstable_rethrow } from "next/navigation";
import { createContext, startTransition, useActionState, useContext, useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { nairaShort, parseAmount } from "@/lib/money";
import type { FormState } from "@/server/form-state";
import { Icon, type IconName } from "./icons";
import { useOpenPortfolio } from "./portfolio";
import { useClosePanel } from "./side-panel";
import { Alert, AlertDescription } from "./ui/alert";
import { Button } from "./ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "./ui/field";
import { Input } from "./ui/input";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "./ui/input-group";
import { NativeSelect } from "./ui/native-select";
import { Spinner } from "./ui/spinner";
import { Textarea } from "./ui/textarea";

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

/** Clears what was sent. Whatever was typed while it was being saved is something new, and stays. */
function clear(form: HTMLFormElement | null, sent: FormData | null) {
  for (const box of form?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    "input:not([type=hidden]), textarea",
  ) ?? [])
    if (box.value === String(sent?.get(box.name) ?? "").replace(/\r\n/g, "\n")) box.value = box.defaultValue;
}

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
    if (now.done && !inline) toast.success(now.done);
    return now;
  }, {});
  const from = useRef<Element | null>(null),
    sent = useRef<FormData | null>(null),
    close = useClosePanel(),
    handled = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!state.n || handled.current === state.n) return;
    handled.current = state.n;
    if (state.done) {
      if (reset) clear(form.current, sent.current);
      if (!inline) close?.();
      onDone?.(state);
      return;
    }
    // Anyone who has already moved on to another field is left there.
    const at = document.activeElement;
    if (at !== from.current && at !== document.body) return;
    const root = form.current?.closest("[role=dialog], main") ?? form.current;
    (
      root?.querySelector<HTMLElement>("[aria-invalid=true]") ?? root?.querySelector<HTMLElement>("[role=alert]")
    )?.focus();
  }, [state, reset, inline, onDone, close, form]);
  const send = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    from.current = document.activeElement;
    const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    sent.current = data;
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
        <Alert variant="destructive" role={started ? undefined : "alert"} tabIndex={-1}>
          <Icon name="alert" />
          <AlertDescription className="font-medium">{error}</AlertDescription>
        </Alert>
      ) : (
        children
      )}
      {state.done && inline && (
        <Alert variant="good" role="status">
          <Icon name="check" />
          <AlertDescription className="font-medium text-good">{state.done}</AlertDescription>
        </Alert>
      )}
    </>
  );
}

/** Says which portfolio a form was filled in for. */
export function Portfolio() {
  const open = useOpenPortfolio();
  return open && <input type="hidden" name="workspace" value={open} />;
}

type FormProps = {
  action: Action;
  submit: string;
  icon?: IconName;
  look?: React.ComponentProps<typeof Button>["variant"];
  size?: React.ComponentProps<typeof Button>["size"];
  reset?: boolean;
  /** Shows the result in the form instead of in the corner. */
  inline?: boolean;
  /** Fills the width with the button, for short forms on their own page. */
  wide?: boolean;
  /** Says what to do first. The button comes after that. */ first?: string;
  className?: string;
  onDone?: (s: FormState) => void;
  children?: React.ReactNode;
};
export function ActionForm({
  action,
  submit,
  icon,
  look,
  size,
  reset,
  inline,
  wide,
  first,
  className = "grid gap-5",
  onDone,
  children,
}: FormProps) {
  const form = useRef<HTMLFormElement>(null),
    { state, send, pending } = useSend(action, { form, reset, inline, onDone });
  return (
    <Problems of={state.fields}>
      <form ref={form} className={className} noValidate onSubmit={send}>
        <Portfolio />
        {children}
        <Say state={state} inline={inline} />
        {first ? (
          <p className="text-muted-foreground">{first}</p>
        ) : (
          <Button variant={look} size={size} className={wide ? "w-full" : "justify-self-start"} disabled={pending}>
            {pending ? <Spinner /> : icon && <Icon name={icon} />}
            {pending ? "Working…" : submit}
          </Button>
        )}
      </form>
    </Problems>
  );
}

type TextFieldProps = {
  label: string;
  name: string;
  hint?: React.ReactNode;
  /** For naira. Repeats what was typed the short way, such as ₦50m, so extra zeros stand out. */
  amount?: boolean;
  /** Keeps the hint beside what is repeated, when the hint says something that matters. */ steady?: boolean;
  as?: "input" | "textarea" | "select";
  /** How many lines a text area starts with. */ rows?: number;
  /** Extra classes for the whole field, such as its width. */ className?: string;
  children?: React.ReactNode;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "children" | "className" | "size">;

/** One question in a form: its name, its answer, and what is wrong with the answer. */
export function TextField({
  label,
  name,
  hint,
  amount,
  steady,
  as = "input",
  className,
  children,
  onChange,
  onBlur,
  ...rest
}: TextFieldProps) {
  const [bad, fixed] = useProblem(name),
    id = useId(),
    note = `${id}-note`,
    [shown, setShown] = useState(false),
    [typed, setTyped] = useState(String(rest.value ?? rest.defaultValue ?? ""));
  const echo = amount && echoOf(rest.value !== undefined ? String(rest.value) : typed),
    help =
      steady && echo ? (
        <>
          <span className="font-medium text-foreground">{echo}.</span> {hint}
        </>
      ) : (
        echo || hint
      ),
    control = {
      id,
      name,
      "aria-invalid": bad ? (true as const) : undefined,
      "aria-describedby": bad || help ? note : undefined,
      ...rest,
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
        fixed();
        if (amount) setTyped(e.target.value);
        onChange?.(e);
      },
      onBlur: (e: React.FocusEvent<HTMLInputElement>) => {
        if (amount && rest.value === undefined) e.target.value = grouped(e.target.value);
        onBlur?.(e);
      },
    };
  return (
    <Field className={className} data-invalid={bad ? true : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {as === "textarea" ? (
        <Textarea {...(control as unknown as React.ComponentProps<"textarea">)} />
      ) : as === "select" ? (
        <NativeSelect {...(control as unknown as React.ComponentProps<typeof NativeSelect>)}>{children}</NativeSelect>
      ) : rest.type === "password" ? (
        <InputGroup>
          <InputGroupInput
            {...control}
            type={shown ? "text" : "password"}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className="[&::-ms-reveal]:hidden"
          />
          <InputGroupAddon align="inline-end">
            <InputGroupButton
              size="icon-sm"
              aria-controls={id}
              aria-label={`${shown ? "Hide" : "Show"} ${label.toLowerCase()}`}
              onClick={() => setShown(!shown)}
            >
              <Icon name={shown ? "eye" : "hidden"} size={20} />
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      ) : amount ? (
        <InputGroup>
          <InputGroupAddon>₦</InputGroupAddon>
          <InputGroupInput inputMode="decimal" autoComplete="off" {...control} />
        </InputGroup>
      ) : (
        <Input {...control} />
      )}
      {bad ? (
        <FieldError id={note} role={undefined}>
          {bad}
        </FieldError>
      ) : help ? (
        <FieldDescription id={note} className={echo && !steady ? "font-medium text-foreground" : ""}>
          {help}
        </FieldDescription>
      ) : null}
    </Field>
  );
}

/** Two short questions side by side. */
export const Pair = ({ children }: { children: React.ReactNode }) => (
  <div className="grid gap-5 sm:grid-cols-2 [&>*]:min-w-0">{children}</div>
);
