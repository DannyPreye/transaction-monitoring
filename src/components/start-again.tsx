"use client";
import { startPracticeAgain } from "@/server/actions";
import { ActionForm } from "./form";

export const StartAgain = ({ workspace }: { workspace: string }) => (
  <ActionForm
    action={startPracticeAgain.bind(null, workspace)}
    submit="Clear it and start again"
    icon="undo"
    look="destructive"
  />
);
