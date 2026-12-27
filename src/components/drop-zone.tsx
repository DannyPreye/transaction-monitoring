"use client";
import { useRef, useState } from "react";
import { MAX_BYTES } from "@/lib/size";
import { importEmails } from "@/server/actions";
import { Portfolio, Say, useSend } from "./form";
import { Icon } from "./icons";
import { NativeSelect } from "./ui/native-select";
import { Spinner } from "./ui/spinner";

export type AccountChoice = { id: string; label: string; bank: string };

/** Drop files anywhere in the box, or press it to choose them. Reading starts at once, because it is safe to repeat. */
export function DropZone({
  accounts,
  chosen,
  stay,
}: {
  /** The accounts a statement may be for. On a company's own page, only that company's. */ accounts: AccountChoice[];
  /** The one it is for, when that is clear already. */ chosen?: string;
  /** Keeps this page open afterwards, for a company's own page. */ stay?: boolean;
}) {
  const form = useRef<HTMLFormElement>(null),
    input = useRef<HTMLInputElement>(null),
    [over, setOver] = useState(false),
    [names, setNames] = useState<string[]>([]),
    [tooBig, setTooBig] = useState<string | null>(null),
    { state, send, pending } = useSend(importEmails, { form });
  const take = (files: FileList | null) => {
    if (!files?.length || pending) return;
    const list = [...files],
      all = list.reduce((a, f) => a + f.size, 0);
    setNames(list.map((f) => f.name));
    if (all > MAX_BYTES) {
      setTooBig(`That is ${(all / 1048576).toFixed(1)} MB. Files can be up to 8 MB together, so import them in parts.`);
      return;
    }
    setTooBig(null);
    if (input.current && input.current.files !== files) input.current.files = files;
    form.current?.requestSubmit();
  };
  return (
    <form ref={form} onSubmit={send} className="grid grid-cols-1 gap-4">
      <Portfolio />
      {stay && <input type="hidden" name="stay" value="1" />}
      <label
        className={`relative grid min-h-52 cursor-pointer place-content-center justify-items-center gap-2 rounded-xl border-2 border-dashed px-6 py-9 text-center transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/40 ${over ? "border-water bg-accent" : "border-line-strong bg-card hover:border-water hover:bg-muted"} ${pending ? "pointer-events-none" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          take(e.dataTransfer.files);
        }}
      >
        {pending ? <Spinner className="size-8 text-water" /> : <Icon name="inbox" size={34} className="text-water" />}
        <span className="mt-1 text-lg font-semibold" aria-live="polite">
          {pending
            ? `Reading ${names.length === 1 ? names[0] : `${names.length} files`}…`
            : over
              ? "Let go to read it"
              : "Drop the bank’s files here, or choose them"}
        </span>
        <span className="max-w-[56ch] text-muted-foreground">
          Notification emails (.mbox, .eml, or a ZIP or .csv of them), or a bank statement as a table (.csv). Up to 8
          MB.
        </span>
        <input
          ref={input}
          type="file"
          name="file"
          multiple
          accept=".zip,.mbox,.eml,.csv,.txt,.md,application/zip,message/rfc822,application/mbox,text/csv"
          className="absolute inset-0 cursor-pointer opacity-0"
          aria-label="Choose files to import"
          onChange={(e) => take(e.target.files)}
        />
      </label>
      {tooBig ? <Say state={{ error: tooBig }} /> : <Say state={state} />}
      {stay && accounts.length === 1 ? (
        <input type="hidden" name="account" value={accounts[0].id} />
      ) : (
        accounts.length > 0 && (
          <label className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-meta text-muted-foreground">
            For a statement that does not name its account:
            <NativeSelect
              name="account"
              defaultValue={chosen ?? (stay ? accounts[0].id : "")}
              className="w-auto max-w-full"
            >
              {!stay && <option value="">Choose the account</option>}
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </NativeSelect>
          </label>
        )
      )}
    </form>
  );
}
