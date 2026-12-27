"use client";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { saveNote } from "@/server/actions";
import { Icon } from "./icons";
import { Button } from "./ui/button";

/** Puts a suggested action on the company's list, so a suggestion turns into something somebody does. */
export function PlanButton({ companyId, text }: { companyId: string; text: string }) {
  const [planned, setPlanned] = useState(false),
    [busy, start] = useTransition();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={busy || planned}
      className={planned ? "disabled:cursor-default" : ""}
      onClick={() =>
        start(async () => {
          const f = new FormData();
          f.set("kind", "action");
          f.set("body", text);
          const s = await saveNote({ companyId }, {}, f);
          if (s.error) toast.error(s.error);
          else {
            setPlanned(true);
            toast.success("On the company’s list of actions.");
          }
        })
      }
    >
      <Icon name={planned ? "check" : "plan"} size={16} />
      {planned ? "Recorded as an action" : "Record as an action"}
    </Button>
  );
}
