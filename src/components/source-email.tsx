"use client";
import { useState } from "react";
import type { Field, Mark } from "@/lib/trace";
import { pieces } from "./parts";
import { Card } from "./ui/card";

export type Read = {
  label: string;
  value: React.ReactNode;
  /** Where in the notification it came from. */ field?: Field;
};

/**
 * What was recorded, beside the notification it came from. Pointing at a line shows where it was read, and pointing at a
 * marked word shows what it became. The notification is only ever shown as text.
 */
export function SourceEmail({
  title,
  read,
  text,
  marks,
  head,
  below,
  children,
}: {
  title: string;
  read: Read[];
  text: string;
  marks: Mark[];
  head: {
    from: string;
    subject: string;
    sent: string | null;
    to: string | null;
    /** A row from a table or a pasted text message, which nobody sent as an email. */ row?: boolean;
  };
  /** Shown under what was read. */ below?: React.ReactNode;
  /** Shown under the notification. */ children?: React.ReactNode;
}) {
  const [on, setOn] = useState<Field | null>(null),
    marked = new Set(marks.map((m) => m.field)),
    parts: React.ReactNode[] = [];
  let at = 0;
  for (const m of marks) {
    if (m.start < at) continue;
    parts.push(text.slice(at, m.start));
    parts.push(
      <mark
        key={m.start}
        data-on={on === m.field || undefined}
        onPointerEnter={() => setOn(m.field)}
        onPointerLeave={() => setOn(null)}
      >
        {text.slice(m.start, m.end)}
      </mark>,
    );
    at = m.end;
  }
  parts.push(text.slice(at));
  return (
    <div className="grid grid-cols-1 items-start gap-4 @5xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <div className="grid grid-cols-1 min-w-0 gap-4">
        <Card className="gap-3 px-5">
          <h2>{title}</h2>
          <dl className="-mx-2">
            {read.map((r) => (
              <div
                key={r.label}
                className={`flex items-baseline justify-between gap-5 rounded-md border-b px-2 py-2.5 last:border-b-0 ${on && on === r.field ? "bg-marker/45" : ""}`}
                onPointerEnter={() => setOn(r.field && marked.has(r.field) ? r.field : null)}
                onPointerLeave={() => setOn(null)}
              >
                <dt className="shrink-0 text-muted-foreground">{r.label}</dt>
                <dd className={`text-right font-medium tabular-nums ${pieces(r.value)}`}>{r.value}</dd>
              </div>
            ))}
          </dl>
        </Card>
        {below}
      </div>
      <Card id="email" className="scroll-mt-24 gap-0 py-0">
        <div className="border-b bg-muted px-5 py-4 text-meta [overflow-wrap:anywhere]">
          <p className="mb-1 text-muted-foreground">Original notification</p>
          <h2 className="mb-1.5 text-base font-semibold">{head.subject || "No subject"}</h2>
          <div>
            <span className="text-muted-foreground">{head.row ? "Bank" : "From"}</span> {head.from}
          </div>
          {head.to && (
            <div>
              <span className="text-muted-foreground">To</span> {head.to}
            </div>
          )}
          {!head.row && (
            <div className="num">
              <span className="text-muted-foreground">Sent</span> {head.sent ?? "no date given"}
            </div>
          )}
        </div>
        <div className="paper px-5 py-5 leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">{parts}</div>
        {children && <div className="border-t px-5 py-4 text-meta">{children}</div>}
      </Card>
    </div>
  );
}
