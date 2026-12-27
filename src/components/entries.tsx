import Link from "next/link";
import type { Entry } from "@/lib/ledger";
import { naira } from "@/lib/money";
import { who } from "@/lib/rules";
import { clock, dayOf, dayShort } from "@/lib/time";
import { Icon } from "./icons";
import { Money } from "./ui";

export type Row = Entry & { company?: string };
/** Transactions, newest first. A table on a computer, and cards that say the same on a phone. */
export function Entries({ rows, floorOf }: { rows: Row[]; floorOf?: (r: Row) => number }) {
  const companies = rows.some((r) => r.company);
  return (
    <>
      <div className="max-md:hidden">
        <table className="log">
          <thead>
            <tr>
              <th>Date</th>
              <th>Who or what for</th>
              {companies && <th>Company</th>}
              <th>Reference</th>
              <th className="right">Amount</th>
              <th className="right">Cash after, our estimate</th>
              <th className="right">Balance in the email</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="opens">
                <td className="num">
                  <Link href={`/transactions/${r.id}`} className="cover">
                    {dayShort(dayOf(r.at))} <span className="text-soft">{clock(r.at)}</span>
                  </Link>
                </td>
                <td className="font-[590]">{who(r)}</td>
                {companies && <td>{r.company}</td>}
                <td className="ref">{r.reference}</td>
                <td className="right">
                  <Money kind={r.kind} amount={r.amount} />
                </td>
                <td className={`num right ${floorOf && r.total < floorOf(r) ? "font-[620] text-risk" : ""}`}>
                  {naira(r.estimate)}
                </td>
                <td className="num right">
                  {r.reported === null ? (
                    <span className="text-faint">none</span>
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      {naira(r.reported)}
                      <span className={r.reported === r.estimate ? "text-good" : "text-risk"}>
                        <Icon name={r.reported === r.estimate ? "check" : "alert"} size={15} />
                        <span className="sr-only">{r.reported === r.estimate ? "matches" : "does not match"}</span>
                      </span>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="rows md:hidden">
        {rows.map((r) => (
          <li key={r.id} className="opens grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-5 py-3">
            <Link href={`/transactions/${r.id}`} className="cover min-w-0 font-[600]">
              {who(r)}
            </Link>
            <Money kind={r.kind} amount={r.amount} />
            <span className="meta num">
              {dayShort(dayOf(r.at))} {clock(r.at)}, <span className="ref">{r.reference}</span>
            </span>
            <span className={`meta num text-right ${floorOf && r.total < floorOf(r) ? "!text-risk" : ""}`}>
              {naira(r.estimate)} after
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
