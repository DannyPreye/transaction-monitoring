import { z } from "zod";
import { parseAmount } from "./money";

const kobo = z.number().int().nonnegative();
/** The settings behind the alerts. Each company has its own; anything not set uses the default here. */
export const limitsSchema = z.object({
  /** Cash should not fall below this. */ floor: kobo.default(0),
  /** A single payment out above this is worth a look. */ large: kobo.default(0),
  /** Money that comes in and leaves again. */
  passShare: z.number().min(50).max(100).default(90),
  passMinutes: z.number().int().min(1).max(1440).default(30),
  passTimes: z.number().int().min(1).max(100).default(3),
  /** A busy day, compared with the average of the five days before it. */
  jumpTimes: z.number().min(1.1).max(20).default(2),
  /** One payment, compared with the largest earlier one with the same counterparty or purpose. */
  unlikeTimes: z.number().min(1.1).max(20).default(2),
  /** Days in a row with more going out than coming in. */
  drainDays: z.number().int().min(2).max(30).default(3),
  /** The share of money out that goes to one payee. */
  payeeShare: z.number().min(5).max(100).default(20),
  /** How far three days of income may fall below the three days before. */
  incomeDrop: z.number().min(5).max(95).default(30),
});
export type Limits = z.output<typeof limitsSchema>;
export const withDefaults = (l: Partial<Limits>): Limits => limitsSchema.parse(l);

/** What someone typed in the limits form. Money is in naira, and everything else is a plain number. */
const typedNumber = (what: string) =>
  z
    .string(`Enter ${what}.`)
    .trim()
    .regex(/^\d{1,9}(?:\.\d+)?$/, `Enter ${what} as a number.`)
    .transform(Number);
const typedNaira = z.string("Enter an amount in naira.").transform((said, ctx) => {
  const a = parseAmount(said);
  if (a.ok) return a.kobo;
  // No limit at all is a fair choice.
  if (/^\s*0+(?:\.0+)?\s*$/.test(said)) return 0;
  ctx.addIssue({ code: "custom", message: "Enter an amount in naira, such as 2,000,000." });
  return z.NEVER;
});
export const limitsForm = z.object({
  floor: typedNaira,
  large: typedNaira,
  passShare: typedNumber("a percentage").pipe(z.number().min(50, "Use 50 to 100.").max(100, "Use 50 to 100.")),
  passMinutes: typedNumber("minutes").pipe(
    z.int("Use whole minutes.").min(1, "Use 1 to 1,440.").max(1440, "Use 1 to 1,440."),
  ),
  passTimes: typedNumber("a count").pipe(
    z.int("Use a whole number.").min(1, "Use 1 to 100.").max(100, "Use 1 to 100."),
  ),
  jumpTimes: typedNumber("a number").pipe(z.number().min(1.1, "Use 1.1 to 20.").max(20, "Use 1.1 to 20.")),
  unlikeTimes: typedNumber("a number").pipe(z.number().min(1.1, "Use 1.1 to 20.").max(20, "Use 1.1 to 20.")),
  drainDays: typedNumber("days").pipe(z.int("Use whole days.").min(2, "Use 2 to 30.").max(30, "Use 2 to 30.")),
  payeeShare: typedNumber("a percentage").pipe(z.number().min(5, "Use 5 to 100.").max(100, "Use 5 to 100.")),
  incomeDrop: typedNumber("a percentage").pipe(z.number().min(5, "Use 5 to 95.").max(95, "Use 5 to 95.")),
});
export const limitsFrom = (raw: unknown): Limits => limitsForm.parse(raw);
