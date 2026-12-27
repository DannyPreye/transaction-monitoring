"use client";
import type { Limits } from "@/lib/limits";
import { saveLimits } from "@/server/actions";
import { ActionForm, Pair, TextField } from "./form";

const typed = (kobo: number) => (kobo / 100).toLocaleString("en-US");
/** The limits behind one company's alerts. The two that matter most come first. */
export function LimitsForm({ companyId, limits: l }: { companyId: string; limits: Limits }) {
  return (
    <ActionForm action={saveLimits.bind(null, companyId)} submit="Save limits" look="outline">
      <Pair>
        <TextField
          label="Minimum balance"
          name="floor"
          amount
          defaultValue={typed(l.floor)}
          hint="Alert when cash falls below this"
        />
        <TextField
          label="Largest single payment"
          name="large"
          amount
          defaultValue={typed(l.large)}
          hint="Alert when one payment out is above this"
        />
      </Pair>
      <details>
        <summary className="link w-fit">Limits for the other alerts</summary>
        <div className="mt-5 grid gap-x-5 gap-y-5 sm:grid-cols-2 [&>*]:min-w-0">
          <TextField
            label="Money in and out: share that leaves"
            name="passShare"
            inputMode="decimal"
            defaultValue={l.passShare}
            hint="Percent of a payment in"
          />
          <TextField
            label="Money in and out: within"
            name="passMinutes"
            inputMode="numeric"
            defaultValue={l.passMinutes}
            hint="Minutes"
          />
          <TextField
            label="Money in and out: how often"
            name="passTimes"
            inputMode="numeric"
            defaultValue={l.passTimes}
            hint="Times before it is an alert"
          />
          <TextField
            label="Sudden jump"
            name="jumpTimes"
            inputMode="decimal"
            defaultValue={l.jumpTimes}
            hint="Times the average of the five days before"
          />
          <TextField
            label="More out than in"
            name="drainDays"
            inputMode="numeric"
            defaultValue={l.drainDays}
            hint="Days in a row"
          />
          <TextField
            label="Too much to one payee"
            name="payeeShare"
            inputMode="decimal"
            defaultValue={l.payeeShare}
            hint="Percent of money out in 30 days"
          />
          <TextField
            label="Falling income"
            name="incomeDrop"
            inputMode="decimal"
            defaultValue={l.incomeDrop}
            hint="Percent lower over three days"
          />
        </div>
      </details>
    </ActionForm>
  );
}
