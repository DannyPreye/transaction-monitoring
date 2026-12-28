"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { isMicrosoft, NO_MICROSOFT, providerFor, PROVIDERS, signInInput } from "@/lib/mailbox";
import type { Inside, MailNews, MailStep, Writer } from "@/lib/mailbox";
import { count } from "@/lib/money";
import { follow } from "@/lib/steps";
import { dayShort, dayOf, dayText } from "@/lib/time";
import { Pair, Problems, Say, TextField } from "./form";
import { Icon } from "./icons";
import { MailSteps, stepped } from "./mail-steps";
import { Alert, AlertDescription, AlertTitle } from "./ui/alert";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

/** A mailbox that is connected already, to change what is read from it or to give its new password. */
export type Again = { id: string; address: string; host: string };

const Card = ({ className = "", ...rest }: React.ComponentProps<"label">) => (
  <label
    className={`flex cursor-pointer items-start gap-3 rounded-lg border border-line-strong px-3.5 py-3 has-checked:border-water has-checked:bg-accent has-focus-visible:ring-3 has-focus-visible:ring-ring/40 ${className}`}
    {...rest}
  />
);
const Radio = (p: React.ComponentProps<"input">) => (
  <input type="radio" className="mt-0.5 size-4.5 shrink-0 accent-water" {...p} />
);

/** The way into the mailbox. Nothing is kept yet: the next step shows what is there first. */
function SignIn({ again, onIn }: { again?: Again; onIn: (x: Inside) => void }) {
  const form = useRef<HTMLFormElement>(null),
    [address, setAddress] = useState(again?.address ?? ""),
    [where, setWhere] = useState(
      again ? (PROVIDERS.find((p) => p.host === again.host) ?? PROVIDERS.at(-1)!).id : PROVIDERS[0].id,
    ),
    [wrong, setWrong] = useState<Record<string, string>>(),
    [error, setError] = useState<string | null>(null),
    [steps, setSteps] = useState<MailStep[] | null>(null),
    provider = PROVIDERS.find((p) => p.id === where)!,
    microsoft = isMicrosoft(address);
  const bad = (fields: Record<string, string>) => {
    setWrong(fields);
    // The fields have to say so first.
    requestAnimationFrame(() => form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus());
  };
  const send = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (steps) return;
    const said = Object.fromEntries(new FormData(e.currentTarget)),
      checked = signInInput.safeParse(said);
    setError(null);
    setWrong(undefined);
    if (!checked.success)
      return bad(Object.fromEntries(checked.error.issues.map((i) => [String(i.path[0]), i.message]).reverse()));
    setSteps([]);
    try {
      onIn(await follow<MailStep, Inside>("/api/mailbox/look", said, (s) => setSteps((had) => stepped(had ?? [], s))));
    } catch (x) {
      setError((x as Error).message);
      setSteps(null);
    }
  };
  return (
    <Problems of={wrong}>
      <form ref={form} onSubmit={send} noValidate className="grid grid-cols-1 gap-6">
        <TextField
          label="Address of the mailbox"
          name="address"
          type="email"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          readOnly={!!again}
          value={address}
          onChange={(e) => {
            setAddress(e.target.value);
            const found = providerFor(e.target.value);
            if (found) setWhere(found.id);
          }}
          hint="The one that gets the bank’s emails"
        />
        {microsoft ? (
          <Alert variant="watch">
            <Icon name="info" />
            <AlertTitle>This one cannot be connected directly</AlertTitle>
            <AlertDescription className="text-foreground">{NO_MICROSOFT}</AlertDescription>
          </Alert>
        ) : (
          <>
            <fieldset className="min-w-0">
              <legend className="mb-2 font-medium">Who runs it?</legend>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {PROVIDERS.map((p) => (
                  <Card key={p.id} className="items-center">
                    <Radio
                      name="provider"
                      value={p.id}
                      checked={where === p.id}
                      onChange={() => setWhere(p.id)}
                      className="size-4.5 shrink-0 accent-water"
                    />
                    <span className="font-semibold">{p.name}</span>
                  </Card>
                ))}
              </div>
            </fieldset>
            {!provider.host && (
              <TextField
                label="Mail server"
                name="server"
                defaultValue={again?.host}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                hint="Your provider calls it the incoming or IMAP server. For example imap.zoho.com or mail.company.com"
              />
            )}
            <div className="grid gap-3 rounded-lg border bg-muted px-4 py-4">
              <p className="max-w-[62ch]">{provider.how}</p>
              {provider.link && (
                <a
                  href={provider.link.href}
                  target="_blank"
                  rel="noreferrer"
                  className="link inline-flex w-fit items-center gap-1.5 font-semibold"
                >
                  {provider.link.label}
                  <Icon name="out" size={16} />
                </a>
              )}
              <TextField
                key={where}
                label={provider.host ? "App password" : "Password"}
                name="password"
                type="password"
                // Not a sign-in to this site, so the browser should not fill in or save that one here.
                autoComplete="one-time-code"
                className="mt-1"
              />
            </div>
            {steps ? (
              <MailSteps steps={steps.length ? steps : [{ say: "Calling the mail server" }]} />
            ) : (
              <>
                <Say state={{ error: error ?? undefined, fields: wrong }}>
                  {wrong && (
                    <p className="font-medium text-destructive" role="alert">
                      Check what is marked in red.
                    </p>
                  )}
                </Say>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
                  <Button>
                    <Icon name="search" />
                    Look inside
                  </Button>
                  <span className="text-meta text-muted-foreground">Shows who writes there. Opens no email yet.</span>
                </div>
              </>
            )}
          </>
        )}
      </form>
    </Problems>
  );
}

const FEW = 8;
/** One person or bank that writes to the mailbox, with a box to tick. */
function WriterRow({ w, on, tick }: { w: Writer; on: boolean; tick: () => void }) {
  return (
    <li>
      <label className="flex cursor-pointer items-start gap-3.5 px-4 py-3 hover:bg-muted has-checked:bg-accent/55">
        <input
          type="checkbox"
          checked={on}
          onChange={tick}
          aria-label={`${w.name || w.address}, ${count(w.emails, "email")}`}
          className="mt-0.5 size-5 shrink-0 accent-water"
        />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold [overflow-wrap:anywhere]">{w.name || w.address}</span>
            {w.bank ? <Badge variant="good">{w.bank}</Badge> : w.likely && <Badge variant="plain">Bank alerts</Badge>}
            {w.doubt && <Badge variant="watch">Not confirmed</Badge>}
          </span>
          {w.name && (
            <span className="block text-meta text-muted-foreground [overflow-wrap:anywhere]">{w.address}</span>
          )}
          <span className="block truncate text-meta text-muted-foreground">
            {w.last && `${dayShort(dayOf(w.last))}: `}
            {w.subject || "No subject"}
          </span>
          {w.doubt && (
            <span className="mt-1 block text-meta text-amber">
              The mail server could not confirm that these really come from {w.address.split("@")[1]}. Tick it only if
              you know why, for example because they are forwarded.
            </span>
          )}
        </span>
        <span className="num shrink-0 pt-0.5 text-meta text-muted-foreground">{count(w.emails, "email")}</span>
      </label>
    </li>
  );
}

/** What the app may read. The senders that look like banks are ticked, and the rest is up to the person. */
function Choose({ first, again, shared, back }: { first: Inside; again?: Again; shared: boolean; back: () => void }) {
  const router = useRouter(),
    top = useRef<HTMLHeadingElement>(null),
    ticked = (x: Inside) => new Set(x.writers.filter((w) => (w.bank || w.likely) && !w.doubt).map((w) => w.address)),
    [x, setX] = useState(first),
    [on, setOn] = useState(() => ticked(first)),
    [everyone, setEveryone] = useState(false),
    [seek, setSeek] = useState(""),
    [all, setAll] = useState(false),
    [busy, setBusy] = useState<"look" | "read" | null>(null),
    [steps, setSteps] = useState<MailStep[]>([]),
    [error, setError] = useState<string | null>(null);
  useEffect(() => top.current?.focus(), []);
  const find = seek.trim().toLowerCase(),
    found = find
      ? x.writers.filter((w) => `${w.name} ${w.address} ${w.subject}`.toLowerCase().includes(find))
      : x.writers,
    shown = all || find ? found : found.filter((w, i) => i < FEW || on.has(w.address)),
    chosen = x.writers.filter((w) => on.has(w.address)),
    reads = everyone ? x.emails : chosen.reduce((a, w) => a + w.emails, 0);
  const step = (s: MailStep) => setSteps((had) => stepped(had, s)),
    begin = (what: "look" | "read") => {
      setBusy(what);
      setSteps([]);
      setError(null);
    };
  const look = async (folder: string, since: string) => {
    if (!since) return;
    begin("look");
    try {
      const now = await follow<MailStep, Inside>("/api/mailbox/look", { ticket: x.ticket, folder, since }, step);
      setX(now);
      setOn(ticked(now));
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(null);
  };
  const connect = async () => {
    begin("read");
    try {
      const news = await follow<MailStep, MailNews>(
        "/api/mailbox/connect",
        { ticket: x.ticket, everyone, senders: everyone ? [] : [...on], again: again?.id },
        step,
      );
      toast.success(news.say, { duration: 8000 });
      router.push(news.to ?? "/import");
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  };
  return (
    <div className="grid grid-cols-1 gap-6">
      <div className="flex items-start gap-3.5">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-good-wash text-good">
          <Icon name="check" size={21} />
        </span>
        <div className="min-w-0">
          <h2 ref={top} tabIndex={-1} className="text-lg [overflow-wrap:anywhere] outline-none">
            {x.address} is open
          </h2>
          <p className="text-muted-foreground">Now say what the app may read there. Nothing has been read yet.</p>
        </div>
      </div>
      <fieldset disabled={!!busy} className="grid min-w-0 grid-cols-1 gap-6 disabled:opacity-60">
        <Pair>
          <TextField
            as="select"
            label="Folder"
            name="folder"
            value={x.folder}
            onChange={(e) => look(e.target.value, x.since)}
          >
            {x.folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </TextField>
          <TextField
            key={x.since}
            label="Emails since"
            name="since"
            type="date"
            defaultValue={x.since}
            onBlur={(e) => e.target.value !== x.since && look(x.folder, e.target.value)}
          />
        </Pair>
        <fieldset className="grid min-w-0 grid-cols-1 gap-2.5">
          <legend className="mb-2 font-medium">Which emails may it open?</legend>
          <Card>
            <Radio name="who" checked={!everyone} onChange={() => setEveryone(false)} />
            <span>
              <span className="block font-semibold">Only from the senders I tick</span>
              <span className="block text-meta text-muted-foreground">
                Right for a mailbox that gets other mail too. Emails from anybody else are never opened.
              </span>
            </span>
          </Card>
          <Card>
            <Radio name="who" checked={everyone} onChange={() => setEveryone(true)} />
            <span>
              <span className="block font-semibold">Every email in this folder</span>
              <span className="block text-meta text-muted-foreground">
                Right for a mailbox or a folder that gets nothing but bank notifications.
              </span>
            </span>
          </Card>
        </fieldset>
        {!everyone && (
          <div>
            <div className="mb-2 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
              <h3 className="font-medium">
                Senders since {dayText(x.since)}
                <span className="font-normal text-muted-foreground">
                  , {chosen.length} of {x.writers.length} ticked
                </span>
              </h3>
              {x.writers.length > FEW && (
                <Input
                  type="search"
                  value={seek}
                  onChange={(e) => setSeek(e.target.value)}
                  placeholder="Find a sender"
                  aria-label="Find a sender"
                  className="h-9 w-full sm:w-56"
                />
              )}
            </div>
            {shown.length ? (
              <ul className="rows overflow-hidden rounded-lg border">
                {shown.map((w) => (
                  <WriterRow
                    key={w.address}
                    w={w}
                    on={on.has(w.address)}
                    tick={() =>
                      setOn((had) => {
                        const now = new Set(had);
                        if (!now.delete(w.address)) now.add(w.address);
                        return now;
                      })
                    }
                  />
                ))}
              </ul>
            ) : (
              <p className="rounded-lg border border-dashed px-4 py-5 text-muted-foreground">
                {x.writers.length
                  ? "No sender matches that."
                  : "Nobody has written to this folder since then. Choose another folder or an earlier day."}
              </p>
            )}
            {!find && found.length > shown.length && (
              <Button type="button" variant="link" className="mt-2.5 px-0" onClick={() => setAll(true)}>
                Show all {found.length} senders
              </Button>
            )}
            {x.looked < x.emails && (
              <p className="mt-2.5 text-meta text-muted-foreground">
                These wrote the latest {x.looked.toLocaleString("en-US")} of {x.emails.toLocaleString("en-US")} emails.
              </p>
            )}
            {chosen.length > 0 && (
              <p className="mt-2.5 max-w-[70ch] text-meta text-muted-foreground">
                If one of these banks starts to write from another address of its own, that is read too.
              </p>
            )}
          </div>
        )}
      </fieldset>
      {!x.checks && x.looked > 0 && (
        <Alert variant="watch">
          <Icon name="alert" />
          <AlertTitle>Fakes cannot be spotted here</AlertTitle>
          <AlertDescription className="text-foreground">
            This mail server does not say whether it checked who really sent each email. Someone who writes from a
            made-up bank address would be believed, so watch for transactions that you do not expect.
          </AlertDescription>
        </Alert>
      )}
      {shared && (
        <Alert variant="watch">
          <Icon name="person" />
          <AlertTitle>Several people use this login</AlertTitle>
          <AlertDescription className="text-foreground">
            Whatever is read from this mailbox, everybody with this login can see. Use one that is made for testing.
            Nobody can see its password.
          </AlertDescription>
        </Alert>
      )}
      {error && <Say state={{ error }} />}
      {busy ? (
        <MailSteps steps={steps.length ? steps : [{ say: "Calling the mail server" }]} />
      ) : (
        <div className="flex flex-wrap items-center gap-2.5">
          <Button onClick={connect} disabled={!everyone && !chosen.length} className="disabled:cursor-not-allowed">
            <Icon name="mail" />
            {reads ? `Connect and read ${count(reads, "email")}` : "Connect"}
          </Button>
          <Button variant="outline" onClick={back}>
            Use another mailbox
          </Button>
          {!everyone && !chosen.length && (
            <span className="text-meta text-muted-foreground">Tick at least one sender first.</span>
          )}
        </div>
      )}
    </div>
  );
}

/** Connects a mailbox in two steps: into it, and then what may be read there. */
export function ConnectMailbox({ again, shared }: { again?: Again; shared: boolean }) {
  const [x, setX] = useState<Inside | null>(null);
  return x ? (
    <Choose first={x} again={again} shared={shared} back={() => setX(null)} />
  ) : (
    <SignIn again={again} onIn={setX} />
  );
}
