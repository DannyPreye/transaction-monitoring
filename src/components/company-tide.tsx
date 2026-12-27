import Link from "next/link";
import { bankName } from "@/lib/banks";
import { bankCheck } from "@/lib/ledger";
import { naira } from "@/lib/money";
import { momentShort } from "@/lib/time";
import type { CompanyBooks } from "@/server/books";
import { cashOf, chartOf } from "@/server/view";
import { Gauge } from "./gauge";
import { Icon } from "./icons";
import { Waterline } from "./waterline";

/** The bank's own newest balance beside ours, account by account. The two are never mixed. */
export function BankSays({ b }: { b: CompanyBooks }) {
  return b.accounts.map((a) => {
    const { latest, since } = bankCheck(b.entries.filter((e) => e.accountId === a.id));
    return (
      <div key={a.id} className="text-sm">
        <span className="text-soft">
          {bankName(a.bank)} ••{a.last4}:{" "}
        </span>
        {latest ? (
          <>
            <span className="num font-[620]">{naira(latest.reported)}</span>{" "}
            <span className="text-soft">on {momentShort(latest.entry.at)}</span>
            <span className={`mt-0.5 flex items-start gap-1 font-[590] ${latest.gap ? "text-risk" : "text-good"}`}>
              <Icon name={latest.gap ? "alert" : "check"} size={15} className="mt-[3px]" />
              {latest.gap
                ? `${naira(Math.abs(latest.gap))} ${latest.gap > 0 ? "more" : "less"} than our estimate then`
                : `Matched our estimate then${since ? `. ${since} more since` : ""}`}
            </span>
          </>
        ) : (
          <span className="text-soft">no balance given yet</span>
        )}
      </div>
    );
  });
}

/** One company on the overview: how much it has, how close that is to its minimum, and how it got there. */
export function CompanyTide({ b }: { b: CompanyBooks }) {
  const cash = cashOf(b),
    room = cash - b.limits.floor;
  return (
    <article className="card grid gap-x-7 gap-y-5 p-5 md:grid-cols-[250px_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col">
        <div className="flex items-center gap-3">
          <Gauge total={cash} floor={b.limits.floor} />
          <h2 className="min-w-0 leading-tight">
            <Link href={`/companies/${b.id}`} className="hover:underline">
              {b.name}
            </Link>
          </h2>
        </div>
        <div className="mt-4 text-sm text-soft">Cash, our estimate</div>
        <div className="fig mt-1 text-[2.375rem]">{naira(cash)}</div>
        <div className={`num mt-2 font-[620] ${room < 0 ? "text-risk" : ""}`}>
          {naira(Math.abs(room))} {room < 0 ? "under" : "above"} its minimum
        </div>
        <div className="mt-4 border-t border-line pt-3">
          <div className="mb-0.5 text-sm font-[620]">The bank says</div>
          <BankSays b={b} />
        </div>
        <Link href={`/companies/${b.id}`} className="link mt-4 inline-flex items-center gap-1 self-start">
          Open {b.name.split(" ")[0]}
          <Icon name="next" size={16} />
        </Link>
      </div>
      {b.entries.length ? (
        <Waterline {...chartOf(b)} height={214} />
      ) : (
        <p className="self-center text-soft">No transactions yet. The level will show here after an import.</p>
      )}
    </article>
  );
}
