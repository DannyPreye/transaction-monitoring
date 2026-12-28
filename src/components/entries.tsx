import Link from "./link";
import { categoryOf } from "@/lib/category";
import type { Entry } from "@/lib/ledger";
import { naira } from "@/lib/money";
import { counterpartyOf, typeName, who } from "@/lib/rules";
import { clock, dayOf, dayShort, momentShort, timeless } from "@/lib/time";
import { Icon } from "./icons";
import { Money } from "./parts";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

export type Row = Entry & {
  company: string;
  /** Bank and last four digits. */ account: string;
  /** The company's minimum, to mark what went under it. */ floor: number;
};
const small = "block text-meta font-normal text-muted-foreground";

/** Credit or debit, in words, with an arrow in the colour the charts use for it. */
export const Kind = ({ of }: { of: Entry["kind"] }) => (
  <span className="inline-flex items-center gap-1 font-medium">
    <Icon name={of === "credit" ? "in" : "out"} size={16} className={of === "credit" ? "text-water" : "text-buoy"} />
    {typeName(of)}
  </span>
);
/** The other side of a payment. What the bank did not give is said, not guessed. */
export function Counterparty({ of }: { of: Pick<Entry, "party" | "about"> }) {
  const c = counterpartyOf(of);
  if (!c) return <span className="text-muted-foreground">Not given</span>;
  return (
    <>
      {c.name}
      {!c.named && <span className={small}>name not given</span>}
    </>
  );
}
const Reported = ({ r }: { r: Row }) =>
  r.reported === null ? (
    <span className="text-muted-foreground">Not given</span>
  ) : (
    <span className="inline-flex items-center gap-1">
      {naira(r.reported)}
      <span className={r.reported === r.estimate ? "text-good" : "text-risk"}>
        <Icon name={r.reported === r.estimate ? "check" : "alert"} size={15} />
        <span className="sr-only">
          {r.reported === r.estimate ? "matches the estimate" : "does not match the estimate"}
        </span>
      </span>
    </span>
  );

/** The room a table needs for amounts of some length. With less than that there are cards. */
const ROOM = [
  { upTo: 12, table: "@max-[58rem]/list:hidden", cards: "@[58rem]/list:hidden" },
  { upTo: 14, table: "@max-[65rem]/list:hidden", cards: "@[65rem]/list:hidden" },
  { upTo: Infinity, table: "@max-[75rem]/list:hidden", cards: "@[75rem]/list:hidden" },
];
/** Transactions in a list: a table where there is room for every column, and cards that say the same where not. */
export function Entries({ rows, from }: { rows: Row[]; /** Says whose they are. */ from?: "company" | "account" }) {
  const longest = Math.max(
      0,
      ...rows.flatMap((r) => [r.amount, r.estimate, r.reported ?? 0]).map((n) => naira(n).length),
    ),
    room = ROOM.find((x) => longest <= x.upTo)!;
  return (
    <div className="@container/list">
      <div className={room.table}>
        <Table className="[&_:is(td,th)]:px-1.5 @[66rem]/list:[&_:is(td,th)]:px-2 [&_:is(td,th):first-child]:pl-5! [&_:is(td,th):last-child]:pr-5!">
          <TableHeader>
            <TableRow className="[&>th]:h-12 [&>th]:leading-tight [&>th]:whitespace-normal">
              <TableHead>Date and time</TableHead>
              {from && <TableHead>{from === "company" ? "Company and account" : "Account"}</TableHead>}
              <TableHead>Type</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>Counterparty</TableHead>
              <TableHead>Reference</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead className="text-right">Estimated balance</TableHead>
              <TableHead className="text-right">Bank-reported balance</TableHead>
              <TableHead className="text-right">Source</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id} className="relative">
                <TableCell className="num whitespace-nowrap">
                  <Link href={`/transactions/${r.id}`} className="cover">
                    {dayShort(dayOf(r.at))}
                    {!timeless(r.at) && <span className={small}>{clock(r.at)}</span>}
                  </Link>
                </TableCell>
                {from && (
                  <TableCell className={r.company.length < 24 ? "@[66rem]/list:whitespace-nowrap" : ""}>
                    {from === "company" && r.company}
                    <span className={from === "company" ? `${small} tabular-nums` : "tabular-nums"}>{r.account}</span>
                  </TableCell>
                )}
                <TableCell>
                  <Kind of={r.kind} />
                </TableCell>
                <TableCell>
                  {r.about ?? <span className="text-muted-foreground">Not given</span>}
                  <span className={small}>{categoryOf(r).name}</span>
                </TableCell>
                <TableCell>
                  <Counterparty of={r} />
                </TableCell>
                <TableCell
                  className={`code ${r.reference.length > 12 ? "[overflow-wrap:anywhere] whitespace-normal!" : ""}`}
                >
                  {r.reference}
                </TableCell>
                <TableCell className="num text-right font-semibold">
                  {r.kind === "credit" ? "+" : "−"}
                  {naira(r.amount)}
                </TableCell>
                <TableCell className={`num text-right ${r.total < r.floor ? "font-semibold text-risk" : ""}`}>
                  {naira(r.estimate)}
                </TableCell>
                <TableCell className="num text-right">
                  <Reported r={r} />
                </TableCell>
                <TableCell className="text-right">
                  <Link
                    href={`/transactions/${r.id}#email`}
                    className="link relative z-1"
                    aria-label={`Original notification of ${r.reference}`}
                  >
                    Original
                  </Link>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul className={`rows ${room.cards}`}>
        {rows.map((r) => (
          <li
            key={r.id}
            className="relative grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 px-5 py-3 hover:bg-muted max-sm:px-4"
          >
            <Link href={`/transactions/${r.id}`} className="cover min-w-0 font-semibold">
              {who(r)}
            </Link>
            <span className="justify-self-end">
              <Money kind={r.kind} amount={r.amount} />
            </span>
            <span className="text-meta text-muted-foreground tabular-nums">
              {typeName(r.kind)}, {momentShort(r.at)}, <span className="code">{r.reference}</span>
            </span>
            <span className={`num text-right text-meta ${r.total < r.floor ? "text-risk" : "text-muted-foreground"}`}>
              Estimated {naira(r.estimate)}
            </span>
            <span className="text-meta text-muted-foreground">
              {[categoryOf(r).name, from === "company" && r.company, from && r.account].filter(Boolean).join(", ")}
            </span>
            <span className="num text-right text-meta text-muted-foreground">
              {r.reported === null ? (
                "Bank gave none"
              ) : (
                <span className="inline-flex gap-1">
                  Bank <Reported r={r} />
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
