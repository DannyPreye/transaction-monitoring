"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { follow } from "@/lib/steps";
import { Icon } from "./icons";
import { Alert, AlertDescription } from "./ui/alert";
import { Button } from "./ui/button";

/** A line for each thing done so far. The last one is still going. */
export function Progress({ steps, done }: { steps: React.ReactNode[]; done?: boolean }) {
  return (
    <ol className="grid gap-2" aria-live="polite">
      {steps.map((s, i) => {
        const now = !done && i === steps.length - 1;
        return (
          <li key={i} className={`flex items-start gap-2.5 ${now ? "font-medium" : "text-muted-foreground"}`}>
            <Icon
              name={now ? "compass" : "check"}
              size={18}
              className={`mt-0.5 ${now ? "animate-[spin_2.4s_ease-in-out_infinite] text-rose" : "text-good"}`}
            />
            <span className="min-w-0 [overflow-wrap:anywhere]">{s}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** Has AI write a summary, shows how far it is, then shows the page with it. */
export function WriteInsight({
  companyId,
  again,
  auto,
}: {
  companyId: string | null;
  again: boolean;
  /** Starts by itself, once. */ auto?: boolean;
}) {
  const router = useRouter(),
    [steps, setSteps] = useState<string[] | null>(null),
    [error, setError] = useState<string | null>(null),
    [, start] = useTransition(),
    begun = useRef(false);
  const go = useCallback(async () => {
    setError(null);
    setSteps(["Opening the records"]);
    try {
      await follow<string, true>("/api/insight", { companyId }, (s) => setSteps((had) => [...(had ?? []), s]));
      start(() => {
        router.refresh();
        setSteps(null);
      });
    } catch (e) {
      setSteps(null);
      setError((e as Error).message);
    }
  }, [companyId, router]);
  useEffect(() => {
    if (!auto || begun.current) return;
    begun.current = true;
    void Promise.resolve().then(go);
  }, [auto, go]);
  if (steps)
    return (
      <div className="rounded-lg border border-rose-line bg-rose-wash px-4 py-3.5">
        <Progress steps={steps} />
        <p className="mt-2.5 pl-7 text-meta text-muted-foreground">
          AI is writing this. It takes about half a minute, and you can go on reading.
        </p>
      </div>
    );
  return (
    <div className="grid gap-3">
      <Button variant={again ? "outline" : "ai"} onClick={go} className="w-fit">
        <Icon name="compass" />
        {again ? "Write it again" : "Write it with AI"}
      </Button>
      {error && (
        <Alert variant="destructive" role="alert">
          <Icon name="alert" />
          <AlertDescription className="font-medium">{error}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}
