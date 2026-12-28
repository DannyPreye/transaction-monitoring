"use client";
import { Icon } from "./icons";
import { Button } from "./ui/button";

/** What the chat listens for. */
export const ASK = "waterline:ask";
/** Opens the chat and asks this in it, so the page stays open beside the answer. */
export const askHere = (question: string) => window.dispatchEvent(new CustomEvent(ASK, { detail: question }));

/** A button that asks one question in the chat. */
export const AskHere = ({
  question,
  children,
  ...rest
}: { question: string } & Omit<React.ComponentProps<typeof Button>, "onClick">) => (
  <Button variant="ai" {...rest} onClick={() => askHere(question)}>
    <Icon name="compass" />
    {children}
  </Button>
);
