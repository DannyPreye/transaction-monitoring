export type FormState = {
  error?: string;
  /** What is wrong with each answer, by its name. */ fields?: Record<string, string>;
  done?: string;
  /** Changes every time, so the same message twice is still noticed. */ n?: number;
};
