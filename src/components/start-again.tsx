"use client";
import { startPracticeAgain } from "@/server/actions";
import { ActionForm } from "./form";

export const StartAgain = () => (
  <ActionForm action={startPracticeAgain} submit="Clear it and start again" icon="undo" look="destructive" />
);
