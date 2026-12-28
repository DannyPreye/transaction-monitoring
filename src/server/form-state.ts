import type { Handover } from "./people";

export type FormState = {
  error?: string;
  /** What is wrong with each answer, by its name. */ fields?: Record<string, string>;
  done?: string;
  /** A password to hand to somebody. It is shown once, to whoever made it, and kept nowhere. */ handover?: Handover;
  /** Changes every time, so the same message twice is still noticed. */ n?: number;
};
