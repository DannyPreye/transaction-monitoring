"use client";
import { useRef, useState } from "react";
import { MAX_BYTES } from "@/lib/size";
import { importEmails } from "@/server/actions";
import { Portfolio, Say, useSend } from "./form";
import { Icon } from "./icons";
import { Spinner } from "./ui/spinner";

/**
 * Drop files anywhere in the box, or press it to choose them. Reading starts at once, because it is safe to repeat. The
 * supplied ZIP can go in as it is.
 */
export function DropZone() {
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
      <label
        className={`relative grid min-h-56 cursor-pointer place-content-center justify-items-center gap-2 rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/40 ${over ? "border-water bg-accent" : "border-line-strong bg-card hover:border-water hover:bg-muted"} ${pending ? "pointer-events-none" : ""}`}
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
              : "Drop the bank’s notification emails here, or choose a file"}
        </span>
        <span className="max-w-[52ch] text-muted-foreground">
          The supplied ZIP as it is, a mailbox (.mbox), a table of emails (.csv) or single emails (.eml). Up to 8 MB.
        </span>
        <input
          ref={input}
          type="file"
          name="file"
          multiple
          accept=".zip,.mbox,.eml,.csv,.txt,.md,application/zip,message/rfc822,application/mbox,text/csv"
          className="absolute inset-0 cursor-pointer opacity-0"
          aria-label="Choose notification files to import"
          onChange={(e) => take(e.target.files)}
        />
      </label>
      {tooBig ? <Say state={{ error: tooBig }} /> : <Say state={state} />}
    </form>
  );
}
