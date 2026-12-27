import Link from "next/link";
import { bankName } from "@/lib/banks";
import { bankCheck } from "@/lib/ledger";
import { naira } from "@/lib/money";
import { momentShort } from "@/lib/time";
import { cashNow, shortName } from "@/lib/words";
import type { CompanyBooks } from "@/server/books";
import { chartOf } from "@/server/view";
import { Gauge } from "./gauge";
import { Icon } from "./icons";
import { Card } from "./ui/card";
import { Waterline } from "./waterline";

/** The bank's own newest balance beside ours, account by account. The two are never mixed. */
export function BankSays({ b, night }: { b: CompanyBooks; night?: boolean }) {
  const quiet = night ? "text-deep-text" : "text-muted-foreground";
  return b.accounts.map((a) => {
    const { latest, since } = bankCheck(b.entries.filter((e) => e.accountId === a.id));
    return (
      <div key={a.id} className="text-meta">
        <span className={quiet}>
          {bankName(a.bank)} ••{a.last4}:{" "}
        </span>
        {latest ? (
          <>
            <span className="num font-semibold">{naira(latest.reported)}</span>{" "}
            <span className={`num ${quiet}`}>on {momentShort(latest.entry.at)}</span>
            <span
              className={`flex items-start gap-1 font-medium ${latest.gap ? (night ? "text-risk-night" : "text-risk") : night ? "text-good-night" : "text-good"}`}
            >
              <Icon name={latest.gap ? "alert" : "check"} size={15} className="mt-[3px]" />
              {latest.gap
                ? `${naira(Math.abs(latest.gap))} ${latest.gap > 0 ? "more" : "less"} than our estimate then`
                : `The same as our estimate${since ? ` then. ${since} more since` : ""}`}
            </span>
          </>
        ) : (
          <span className={quiet}>no balance given yet</span>
        )}
      </div>
    );
  });
}

/** One company on the overview: how much it has, how close that is to its minimum, and how it got there. */
export function CompanyTide({ b }: { b: CompanyBooks }) {
  const cash = cashNow(b),
    left = cash - b.limits.floor;
  return (
    <Card className="grid gap-x-7 gap-y-5 px-5 md:grid-cols-[250px_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col">
        <div className="flex items-center gap-3">
          <Gauge total={cash} floor={b.limits.floor} />
          <h2 className="min-w-0 leading-tight">
            <Link href={`/companies/${b.id}`} className="hover:underline">
              {b.name}
            </Link>
          </h2>
        </div>
        <div className="mt-4 text-meta text-muted-foreground">Cash, our estimate</div>
        <div className="fig mt-1 text-[2.375rem]">{naira(cash)}</div>
        <div className={`num mt-2 font-semibold ${left < 0 ? "text-risk" : ""}`}>
          {naira(Math.abs(left))} {left < 0 ? "under" : "above"} its minimum
        </div>
        <div className="mt-4 border-t pt-3">
          <div className="mb-0.5 text-meta font-semibold">The bank says</div>
          <BankSays b={b} />
        </div>
        <Link href={`/companies/${b.id}`} className="link mt-4 inline-flex items-center gap-1 self-start">
          Open {shortName(b.name)}
          <Icon name="next" size={16} />
        </Link>
      </div>
      {b.entries.length ? (
        <Waterline {...chartOf(b)} height={222} />
      ) : (
        <p className="self-center text-muted-foreground">
          No transactions yet. The level shows here after an import.
        </p>
      )}
    </Card>
  );
}
