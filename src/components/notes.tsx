"use client";
import Link from "./link";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { count } from "@/lib/money";
import { dayText, moment } from "@/lib/time";
import { saveNote, tickAction } from "@/server/actions";
import type { NoteRow } from "@/server/records";
import { ActionForm, TextField } from "./form";
import { Icon, type IconName } from "./icons";
import { Checkbox } from "./ui/checkbox";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";

const ICONS: Record<NoteRow["kind"], IconName> = { note: "note", action: "plan", status: "check", system: "info" };

/** Writes a note, or plans something to do by a date. */
export function NoteForm({ on }: { on: { companyId?: string; alertId?: string } }) {
  const [kind, setKind] = useState<"note" | "action">("note");
  return (
    <ActionForm
      action={saveNote.bind(null, on)}
      submit={kind === "note" ? "Save observation" : "Record action"}
      look="secondary"
      reset
      className="grid gap-3.5"
    >
      <ToggleGroup
        type="single"
        variant="outline"
        spacing={0}
        value={kind}
        onValueChange={(x) => x && setKind(x as typeof kind)}
        aria-label="What to add"
        className="w-full"
      >
        <ToggleGroupItem value="note" className="flex-1">
          <Icon name="note" size={16} />
          Observation
        </ToggleGroupItem>
        <ToggleGroupItem value="action" className="flex-1">
          <Icon name="plan" size={16} />
          Action
        </ToggleGroupItem>
      </ToggleGroup>
      <input type="hidden" name="kind" value={kind} />
      <TextField
        as="textarea"
        label={kind === "note" ? "What did you find?" : "What needs doing?"}
        name="body"
        maxLength={2000}
      />
      {kind === "action" && <TextField label="By when" name="dueOn" type="date" hint="You can leave this empty" />}
    </ActionForm>
  );
}

/** Everything people wrote, newest first, with what the app did in between. */
export function NoteList({ notes, today, onAlert }: { notes: NoteRow[]; today: string; onAlert?: boolean }) {
  const [busy, start] = useTransition(),
    due = notes.filter((n) => n.kind === "action" && !n.doneAt).length;
  if (!notes.length)
    return (
      <p className="text-muted-foreground">
        Nothing recorded yet. Observations stay with the record for everyone who can see it.
      </p>
    );
  return (
    <>
      {due > 0 && <p className="mb-2 font-medium">{count(due, "action")} still to do</p>}
      <ul className="rows">
        {notes.map((n) => {
          const late = n.kind === "action" && !n.doneAt && !!n.dueOn && n.dueOn < today;
          return (
            <li key={n.id} className="flex items-start gap-3 py-3 first:pt-1 last:pb-0">
              {n.kind === "action" ? (
                <Checkbox
                  checked={!!n.doneAt}
                  disabled={busy}
                  aria-label={`Done: ${n.body}`}
                  className="mt-0.5 size-5"
                  onCheckedChange={() =>
                    start(async () => {
                      const s = await tickAction(n.id);
                      if (s.error) toast.error(s.error);
                      else toast.success(s.done);
                    })
                  }
                />
              ) : (
                <Icon name={ICONS[n.kind]} size={17} className="mt-[3px] text-muted-foreground" />
              )}
              <div className="min-w-0 flex-1">
                <p
                  className={`[overflow-wrap:anywhere] whitespace-pre-wrap ${n.doneAt ? "text-muted-foreground line-through" : ""}`}
                >
                  {n.body}
                </p>
                {n.dueOn && (
                  <p className={`text-meta ${late ? "font-semibold text-risk" : ""}`}>
                    {late ? "Was due" : "Due"} {dayText(n.dueOn)}
                  </p>
                )}
                <p className="mt-0.5 text-meta text-muted-foreground">
                  {n.author ?? "Waterline"}, {moment(n.at)}
                  {!onAlert && n.alertId && (
                    <>
                      , on{" "}
                      <Link href={`/alerts/${n.alertId}`} className="link">
                        {n.alertTitle}
                      </Link>
                    </>
                  )}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
