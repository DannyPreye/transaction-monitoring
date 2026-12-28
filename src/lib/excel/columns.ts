import type { CompanyBooks } from "@/server/books";
import { bankName } from "../banks";
import { categoryOf } from "../category";
import type { Entry } from "../ledger";
import { typeName } from "../rules";
import { dayOf, forInput, timeless } from "../time";
import { C, like, longest, money, S, type Formats } from "./look";
import { linked, serial, type Cell } from "./write";

/** One transaction, with the company it belongs to. */
export type Line = { b: CompanyBooks; e: Entry };
export type Column = {
  id: string;
  title: string;
  width: number;
  right?: boolean;
  cell: (l: Line) => Cell;
  long?: (l: Line) => string;
};

export const accountName = (a: CompanyBooks["accounts"][number]) => `${bankName(a.bank)} ••${a.last4}`;

/** The columns of the register: what it shows of each transaction. */
export function registerColumns(x: {
  /** Where the app is. */ home: string;
  scope: CompanyBooks[];
  list: Line[];
  /** The other side of a payment. */ text: (e: Entry) => string;
  /** The width that amounts need. */ wide: number;
  F: Formats;
}): Column[] {
  const { list, text, wide, F } = x,
    entries = list.map((l) => l.e),
    accounts = new Map(x.scope.flatMap((b) => b.accounts.map((a) => [a.id, accountName(a)]))),
    // With several accounts, the balance of the company is not that of the account.
    shared = x.scope.some((b) => b.accounts.length > 1),
    under = (l: Line) => l.b.limits.floor > 0 && l.e.total < l.b.limits.floor;
  return [
    {
      id: "date",
      title: "Date",
      width: 14,
      cell: ({ e }) => ({ value: serial(dayOf(e.at)), style: like(S.cell, { format: F.day }) }),
    },
    {
      id: "time",
      title: "Time (WAT)",
      width: 12,
      cell: ({ e }) => {
        const [h, m] = forInput(e.at).slice(11).split(":").map(Number);
        // A day without a time is told as such, not as midnight.
        return timeless(e.at)
          ? { style: S.cell }
          : { value: (h * 60 + m) / 1440, style: like(S.muted, { format: "hh:mm" }) };
      },
    },
    {
      id: "company",
      title: "Company",
      width:
        longest(
          list.map((l) => l.b.name),
          14,
          30,
        ) + 2,
      cell: ({ b }) => ({ value: b.name, style: S.wrap }),
      long: ({ b }) => b.name,
    },
    {
      id: "account",
      title: "Account",
      width: longest(accounts.values(), 12, 26) + 2,
      cell: ({ e }) => ({ value: accounts.get(e.accountId) ?? "", style: S.wrap }),
      long: ({ e }) => accounts.get(e.accountId) ?? "",
    },
    {
      id: "reference",
      title: "Reference",
      width:
        longest(
          entries.map((e) => e.reference),
          11,
          32,
        ) + 3,
      cell: ({ e }) => ({ value: linked(`${x.home}/transactions/${e.id}`, e.reference), style: S.link }),
    },
    {
      id: "about",
      title: "Description",
      width:
        longest(
          entries.map((e) => e.about ?? ""),
          20,
          42,
        ) + 2,
      cell: ({ e }) => ({ value: e.about, style: S.wrap }),
      long: ({ e }) => e.about ?? "",
    },
    {
      id: "who",
      title: "Counterparty or purpose",
      width: longest(entries.map(text), 18, 32) + 2,
      cell: ({ e }) => ({ value: text(e), style: S.wrap }),
      long: ({ e }) => text(e),
    },
    {
      id: "category",
      title: "Category",
      width:
        longest(
          entries.map((e) => categoryOf(e).name),
          12,
          26,
        ) + 2,
      cell: ({ e }) => ({ value: categoryOf(e).name, style: S.cell }),
    },
    { id: "type", title: "Type", width: 9, cell: ({ e }) => ({ value: typeName(e.kind), style: S.cell }) },
    ...(["credit", "debit"] as const).map((kind) => ({
      id: kind,
      title: kind === "credit" ? "Inflow (₦)" : "Outflow (₦)",
      width: wide,
      right: true,
      cell: ({ e }: Line): Cell =>
        e.kind === kind
          ? { value: money(e.amount), style: like(S.figure, { format: F.table }) }
          : { style: like(S.figure, { format: F.table }) },
    })),
    {
      id: "estimate",
      title: shared ? "Estimated account balance (₦)" : "Estimated balance (₦)",
      width: wide + 1,
      right: true,
      cell: (l) => ({
        value: money(l.e.estimate),
        style: like(S.figure, { format: F.balance, ...(!shared && under(l) && { color: C.risk, bold: true }) }),
      }),
    },
    ...(shared
      ? [
          {
            id: "total",
            title: "Estimated company balance (₦)",
            width: wide + 1,
            right: true,
            cell: (l: Line): Cell => ({
              value: money(l.e.total),
              style: like(S.figure, { format: F.balance, ...(under(l) && { color: C.risk, bold: true }) }),
            }),
          },
        ]
      : []),
    {
      id: "reported",
      title: "Bank-reported balance (₦)",
      width: wide + 1,
      right: true,
      cell: ({ e }) => ({
        value: e.reported === null ? null : money(e.reported),
        style: like(S.figure, { format: F.balance }),
      }),
    },
    {
      id: "check",
      title: "Bank check",
      width: 13,
      cell: ({ e }) =>
        e.reported === null
          ? { style: S.cell }
          : e.reported === e.estimate
            ? { value: "Match", style: like(S.cell, { color: C.good }) }
            : { value: "Differs", style: like(S.cell, { color: C.risk, bold: true }) },
    },
  ];
}
