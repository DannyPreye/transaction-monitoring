import Link from "next/link";
import { categoryOf } from "@/lib/category";
import type { Entry } from "@/lib/ledger";
import { naira } from "@/lib/money";
import { who } from "@/lib/rules";
import { clock, dayOf, dayShort } from "@/lib/time";
import { Icon } from "./icons";
import { Money } from "./parts";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

export type Row = Entry & {
  company: string;
  /** Bank and last four digits. */ account: string;
  /** The company's minimum, to mark what went under it. */ floor: number;
};
const small = "block text-meta font-normal text-muted-foreground";

/** Transactions in a list. A table on a computer, and cards that say the same on a phone. */
export function Entries({
  rows,
  from,
}: {
  rows: Row[];
  /** Says whose they are, where that is not clear already. */ from?: "company" | "account";
}) {
  return (
    <>
      <div className="max-md:hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Who or what for</TableHead>
              {from && <TableHead>{from === "company" ? "Company and account" : "Account"}</TableHead>}
              <TableHead>Reference</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead className="text-right">Cash after, our estimate</TableHead>
              <TableHead className="text-right">Balance in the email</TableHead>
              <TableHead className="text-right">Source</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id} className="relative">
                <TableCell className="num">
                  <Link href={`/transactions/${r.id}`} className="cover">
                    {dayShort(dayOf(r.at))} <span className="text-muted-foreground">{clock(r.at)}</span>
                  </Link>
                </TableCell>
                <TableCell className="font-medium">
                  {who(r)}
                  <span className={small}>{categoryOf(r).name}</span>
                </TableCell>
                {from && (
                  <TableCell className="num">
                    {from === "company" && r.company}
                    <span className={from === "company" ? small : ""}>{r.account}</span>
                  </TableCell>
                )}
                <TableCell className="code">{r.reference}</TableCell>
                <TableCell className="text-right">
                  <Money kind={r.kind} amount={r.amount} />
                </TableCell>
                <TableCell className={`num text-right ${r.total < r.floor ? "font-semibold text-risk" : ""}`}>
                  {naira(r.estimate)}
                </TableCell>
                <TableCell className="num text-right">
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
                </TableCell>
                <TableCell className="text-right">
                  <Link
                    href={`/transactions/${r.id}#email`}
                    className="link relative z-1 inline-flex items-center gap-1.5"
                    aria-label={`The email behind ${r.reference}`}
                  >
                    <Icon name="mail" size={16} />
                    Email
                  </Link>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul className="rows md:hidden">
        {rows.map((r) => (
          <li key={r.id} className="relative grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-4 py-3">
            <Link href={`/transactions/${r.id}`} className="cover min-w-0 font-semibold">
              {who(r)}
            </Link>
            <Money kind={r.kind} amount={r.amount} />
            <span className="num text-meta text-muted-foreground">
              {dayShort(dayOf(r.at))} {clock(r.at)}, <span className="code">{r.reference}</span>
            </span>
            <span className={`num text-right text-meta ${r.total < r.floor ? "text-risk" : "text-muted-foreground"}`}>
              {naira(r.estimate)} after
            </span>
            <span className="num col-span-2 text-meta text-muted-foreground">
              {[categoryOf(r).name, from === "company" && r.company, from && r.account].filter(Boolean).join(", ")}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
