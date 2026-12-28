"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { follow } from "@/lib/steps";
import { Icon } from "./icons";
import { Alert, AlertDescription } from "./ui/alert";
import { Button } from "./ui/button";
import { Progress } from "./write-insight";

/** Has AI write a report, shows how far it is, then shows the report. */
export function WriteReport({
  companyId,
  again,
  children,
}: {
  companyId: string | null;
  /** There is one already, from before something changed. */ again: boolean;
  /** Other buttons, beside this one. */ children?: React.ReactNode;
}) {
  const router = useRouter(),
    [steps, setSteps] = useState<string[] | null>(null),
    [error, setError] = useState<string | null>(null),
    [, start] = useTransition();
  async function go() {
    setError(null);
    setSteps(["Opening the records"]);
    try {
      await follow<string, string>("/api/report", { companyId }, (s) => setSteps((had) => [...(had ?? []), s]));
      start(() => {
        router.refresh();
        setSteps(null);
      });
    } catch (e) {
      setSteps(null);
      setError((e as Error).message);
    }
  }
  if (steps)
    return (
      <div className="w-full rounded-lg border border-rose-line bg-rose-wash px-4 py-3.5">
        <Progress steps={steps} />
        <p className="mt-2.5 pl-7 text-meta text-muted-foreground">
          AI is writing the report. It takes a minute or two, and you can go on reading.
        </p>
      </div>
    );
  return (
    <div className="grid w-full gap-3">
      <div className="flex flex-wrap gap-2.5">
        <Button variant="ai" onClick={go}>
          <Icon name="compass" />
          {again ? "Write a new report with AI" : "Write the report with AI"}
        </Button>
        {children}
      </div>
      {error && (
        <Alert variant="destructive" role="alert">
          <Icon name="alert" />
          <AlertDescription className="font-medium">{error}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}
