import { z } from "zod";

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
  /** Days in a row with more going out than coming in. */
  drainDays: z.number().int().min(2).max(30).default(3),
  /** The share of money out that goes to one payee. */
  payeeShare: z.number().min(5).max(100).default(20),
  /** How far three days of income may fall below the three days before. */
  incomeDrop: z.number().min(5).max(95).default(30),
});
export type Limits = z.output<typeof limitsSchema>;
export const withDefaults = (l: Partial<Limits>): Limits => limitsSchema.parse(l);
