"use client";
import { useState } from "react";
import type { Step } from "@/lib/insight";
import { follow } from "@/lib/steps";
import type { ShownAnswer } from "@/server/ai/shown";

/** One conversation with AI: what is being asked, how far it is, and the answers so far with the oldest first. */
export function useAsk(page?: () => string) {
  const [asked, setAsked] = useState<string | null>(null),
    [steps, setSteps] = useState<Step[]>([]),
    [error, setError] = useState<{ question: string; says: string } | null>(null),
    [answers, setAnswers] = useState<ShownAnswer[]>([]);
  /** Asks with the conversation so far behind it. Gives back whether an answer came. */
  const send = async (said: string) => {
    const question = said.trim();
    if (!question || asked) return false;
    setError(null);
    setSteps([]);
    setAsked(question);
    try {
      const a = await follow<Step, ShownAnswer>(
        "/api/ask",
        { question, follow: answers.slice(-4).map((x) => x.id), page: page?.().slice(0, 300) },
        (s) => setSteps((had) => [...had, s]),
      );
      setAnswers((had) => [...had, a]);
      return true;
    } catch (e) {
      setError({ question, says: (e as Error).message });
      return false;
    } finally {
      setAsked(null);
    }
  };
  return { asked, steps, error, setError, answers, setAnswers, send };
}
