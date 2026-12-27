"use client";
import { useState } from "react";
import { removeWorkspace } from "@/server/actions";
import { ActionForm } from "./form";
import { Button } from "./ui/button";
import { Icon } from "./icons";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "./ui/dialog";

/** Deletes a portfolio that someone made, after asking once more. */
export function DeletePortfolio({ id, name }: { id: string; name: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="destructive">
          <Icon name="trash" />
          Delete this portfolio
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md gap-5 p-6">
        <DialogHeader>
          <DialogTitle className="text-xl">Delete “{name}”?</DialogTitle>
          <DialogDescription>
            Its companies, emails, transactions, alerts and notes are removed for good. Your other portfolios stay as
            they are.
          </DialogDescription>
        </DialogHeader>
        <ActionForm action={removeWorkspace.bind(null, id)} submit="Yes, delete it" icon="trash" look="destructive" />
      </DialogContent>
    </Dialog>
  );
}
