"use client";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { changeAlerts } from "@/server/actions";
import { ActionForm, TextField } from "./form";
import { Icon, type IconName } from "./icons";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";

type Status = "open" | "looking" | "resolved";
const STEPS: { id: Status; label: string; icon: IconName }[] = [
  { id: "open", label: "Open", icon: "alert" },
  { id: "looking", label: "Under review", icon: "eye" },
  { id: "resolved", label: "Resolved", icon: "check" },
];
export const STATUS: Record<Status, string> = { open: "Open", looking: "Under review", resolved: "Resolved" };

/** Closing an alert needs a few words, so whoever reads it later knows what was found. */
export function ResolveForm({ ids, submit = "Resolve" }: { ids: string[]; submit?: string }) {
  return (
    <ActionForm action={changeAlerts.bind(null, ids)} submit={submit} icon="check" className="grid gap-3.5">
      <input type="hidden" name="status" value="resolved" />
      <TextField
        as="textarea"
        label="Your observation"
        name="note"
        maxLength={2000}
        hint="What did you find? It stays with the alert, so the next person knows"
      />
    </ActionForm>
  );
}

/** Where an alert stands, in three steps. Choosing one moves it there; the last one asks what was found. */
export function AlertStatus({ id, status }: { id: string; status: Status }) {
  const [asked, setAsked] = useState(false),
    [pending, start] = useTransition(),
    shown = asked && status !== "resolved" ? "resolved" : status;
  const move = (to: Status) => {
    if (to === "resolved") return setAsked(true);
    setAsked(false);
    if (to === status) return;
    start(async () => {
      const f = new FormData();
      f.set("status", to);
      f.set("note", "");
      const s = await changeAlerts([id], {}, f);
      if (s.error) toast.error(s.error);
      else toast.success(s.done);
    });
  };
  return (
    <div className="grid grid-cols-1 gap-4">
      <ToggleGroup
        type="single"
        variant="outline"
        spacing={0}
        value={shown}
        disabled={pending}
        onValueChange={(x) => x && move(x as Status)}
        aria-label="Status of this alert"
        className="w-full"
      >
        {STEPS.map((s) => (
          <ToggleGroupItem
            key={s.id}
            value={s.id}
            className="h-10 min-w-0 flex-auto px-2.5! max-[350px]:px-1.5! max-[350px]:[&_svg]:hidden data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
          >
            <Icon name={s.icon} size={16} />
            {s.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {asked && status !== "resolved" && <ResolveForm ids={[id]} submit="Mark as resolved" />}
    </div>
  );
}
