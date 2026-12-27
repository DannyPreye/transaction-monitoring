"use client";
import { useState } from "react";
import { ActionForm, type Action } from "./form";
import { Icon, type IconName } from "./icons";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "./ui/dialog";

/** A button that asks once more before it does something that cannot be taken back. */
export function Confirm({
  label,
  icon = "trash",
  title,
  text,
  yes,
  action,
  children,
  ...button
}: {
  label: string;
  icon?: IconName;
  title: string;
  /** What will be gone. */ text: React.ReactNode;
  yes: string;
  action: Action;
  children?: React.ReactNode;
} & Omit<React.ComponentProps<typeof Button>, "title" | "children">) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="destructive" {...button}>
          <Icon name={icon} />
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md gap-5 p-6">
        <DialogHeader>
          <DialogTitle className="text-xl [overflow-wrap:anywhere]">{title}</DialogTitle>
          <DialogDescription>{text}</DialogDescription>
        </DialogHeader>
        <ActionForm action={action} submit={yes} icon={icon} look="destructive" onDone={() => setOpen(false)}>
          {children}
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
