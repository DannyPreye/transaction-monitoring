"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import type { MailNews, MailStep } from "@/lib/mailbox";
import { follow } from "@/lib/steps";
import { Icon } from "./icons";
import { Button } from "./ui/button";
import { Spinner } from "./ui/spinner";

/** Reads a mailbox now, and says what came in. */
export function CheckNow({ id, address }: { id: string; address: string }) {
  const router = useRouter(),
    [step, setStep] = useState<MailStep | null>(null);
  const go = async () => {
    setStep({ say: "Calling the mail server" });
    try {
      const news = await follow<MailStep, MailNews>("/api/mailbox/read", { id }, setStep),
        to = news.to;
      toast.success(
        news.say,
        to ? { duration: 10_000, action: { label: "Show", onClick: () => router.push(to) } } : {},
      );
    } catch (e) {
      toast.error((e as Error).message, { duration: 10_000 });
    }
    setStep(null);
    router.refresh();
  };
  return (
    <Button variant="outline" size="sm" onClick={go} disabled={!!step} aria-label={`Check ${address} now`}>
      {step ? <Spinner /> : <Icon name="refresh" size={16} />}
      <span aria-live="polite">{step ? (step.of ? `${step.n} of ${step.of}` : "Checking…") : "Check now"}</span>
    </Button>
  );
}
