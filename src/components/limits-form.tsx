"use client";
import type { Limits } from "@/lib/limits";
import { saveLimits } from "@/server/actions";
import { ActionForm, Pair, TextField } from "./form";

const typed = (kobo: number) => (kobo / 100).toLocaleString("en-US");
/** The thresholds behind one company's alerts. The two that matter most come first. */
export function LimitsForm({ companyId, limits: l }: { companyId: string; limits: Limits }) {
  return (
    <ActionForm action={saveLimits.bind(null, companyId)} submit="Save thresholds" look="outline">
      <Pair>
        <TextField
          label="Minimum liquidity threshold"
          name="floor"
          amount
          defaultValue={typed(l.floor)}
          hint="Alert when the balance is below this"
        />
        <TextField
          label="Large outgoing transfer threshold"
          name="large"
          amount
          defaultValue={typed(l.large)}
          hint="Alert when one transfer is above this"
        />
      </Pair>
      <details>
        <summary className="link w-fit">Thresholds for the other alerts</summary>
        <div className="mt-5 grid gap-x-5 gap-y-5 sm:grid-cols-2 [&>*]:min-w-0">
          <TextField
            label="Pass-through: share that leaves"
            name="passShare"
            inputMode="decimal"
            defaultValue={l.passShare}
            hint="Percent of a credit"
          />
          <TextField
            label="Pass-through: within"
            name="passMinutes"
            inputMode="numeric"
            defaultValue={l.passMinutes}
            hint="Minutes"
          />
          <TextField
            label="Pass-through: how often"
            name="passTimes"
            inputMode="numeric"
            defaultValue={l.passTimes}
            hint="Times before it is an alert"
          />
          <TextField
            label="Sudden increase"
            name="jumpTimes"
            inputMode="decimal"
            defaultValue={l.jumpTimes}
            hint="Times the average of the five days before, for outflows and for the number of transactions"
          />
          <TextField
            label="Deviation from historical behaviour"
            name="unlikeTimes"
            inputMode="decimal"
            defaultValue={l.unlikeTimes}
            hint="Times the largest earlier payment with the same counterparty or purpose"
          />
          <TextField
            label="Negative net cash flow"
            name="drainDays"
            inputMode="numeric"
            defaultValue={l.drainDays}
            hint="Days in a row"
          />
          <TextField
            label="Concentration of payments"
            name="payeeShare"
            inputMode="decimal"
            defaultValue={l.payeeShare}
            hint="Percent of 30 days of outflows that goes to one payee"
          />
          <TextField
            label="Drop in incoming cash flow"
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
