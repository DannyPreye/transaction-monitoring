import Papa from "papaparse";
import { LABELS, type Part } from "./banks/labels";
import { direction, labelled, squash } from "./banks/lines";
import { BadFile, MAX_EMAILS, type MailFile } from "./mail";
import { parseAmount, parseBalance, type Kobo } from "./money";
import type { Listed } from "./registry";
import { readTime } from "./time";

/*
 * A table of transactions: a bank statement saved as .csv, or what another system exports. Every row becomes a record
 * of its own, written out under its own headings, and then goes through the same reading and the same checks as an
 * email. So a row can be traced, held, completed or found to be a copy just as an email can.
 */
type Column = Part | "company";
const COMPANY = [
  "Company",
  "Portfolio Company",
  "Company Name",
  "Account Name",
  "Account Holder",
  "Customer",
  "Customer Name",
  "Client",
  "Client Name",
  "Borrower",
  "Business",
  "Entity",
];
/** What a heading is for. "Amount (NGN)" and "amount" are the same heading. */
const HEADINGS = new Map<string, Column>([
  ...(Object.entries(LABELS) as [Part, string[]][]).flatMap(([part, names]) =>
    names.map((n): [string, Column] => [squash(n), part]),
  ),
  ...COMPANY.map((n): [string, Column] => [squash(n), "company"]),
]);
const columnOf = (heading: string) => HEADINGS.get(squash(heading));

type Heads = { heading: string; column: Column | undefined }[];
/** The headings, if this row has what a table of transactions cannot do without: a date and an amount. */
function headsIn(row: string[]): Heads | null {
  const heads = row.map((h) => ({ heading: h.trim(), column: columnOf(h) })),
    has = (c: Column) => heads.some((h) => h.column === c);
  return has("time") && (has("amount") || has("moneyIn") || has("moneyOut")) && heads.filter((h) => h.column).length > 2
    ? heads
    : null;
}
/** A statement has a few lines about the account before its table starts. */
const MOST_ABOVE = 40;
function tableIn(rows: string[][]) {
  for (let at = 0; at < Math.min(rows.length, MOST_ABOVE); at++) {
    const heads = headsIn(rows[at]);
    if (heads) return { at, heads };
  }
  return null;
}
const parse = (text: string, preview?: number) =>
  Papa.parse<string[]>(text, { skipEmptyLines: "greedy", preview }).data.map((r) =>
    r.map((c) => c.replace(/[\r\n\t]+/g, " ").trim()),
  );
export const isTable = (text: string) => tableIn(parse(text, MOST_ABOVE)) !== null;

const zero = (said: string) => /^[-\s]*(?:NGN|₦|N)?\s*0*(?:\.0*)?\s*-*$/i.test(said);
const TOTAL =
  /^(?:sub ?-?total|grand total|totals?|opening balance|closing balance|balance (?:b|c)\/?f(?:wd)?|(?:balance )?(?:brought|carried) forward)\b/i;

/** Whether the months of a column of dates come first, going by the whole column: one "12/25/2026" settles it. */
function monthFirst(said: string[]) {
  const pairs = said.flatMap((d) => {
      const m = /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}\b/.exec(d);
      return m ? [[Number(m[1]), Number(m[2])]] : [];
    }),
    sorted = (order: (string | number)[]) =>
      order.every((x, i) => !i || x >= order[i - 1]) || order.every((x, i) => !i || x <= order[i - 1]);
  if (pairs.some(([a]) => a > 12)) return false;
  if (pairs.some(([, b]) => b > 12)) return true;
  // Nothing settles it. Statements are in order, so the reading that keeps them in order is the right one.
  const key = (swap: boolean) =>
    said.flatMap((d) => {
      const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/.exec(d);
      return m ? [Number(m[3]) * 10_000 + Number(m[swap ? 1 : 2]) * 100 + Number(m[swap ? 2 : 1])] : [];
    });
  return pairs.length > 2 && !sorted(key(false)) && sorted(key(true));
}

type Row = {
  position: number;
  cells: string[];
  at: Date | null;
  account: string;
  moved: Kobo | null;
  balance: Kobo | null;
};
/** Whether the newest row is first, going by the dates, or by the balances when every row has the same date. */
function newestFirst(rows: Row[]) {
  const dated = rows.filter((r) => r.at),
    [first, last] = [dated[0]?.at?.getTime(), dated.at(-1)?.at?.getTime()];
  if (first === undefined || first !== last) return first !== undefined && first > last!;
  let down = 0,
    up = 0;
  for (const its of Map.groupBy(rows, (r) => r.account).values())
    for (let i = 1; i < its.length; i++) {
      const [a, b] = [its[i - 1], its[i]];
      if (a.balance === null || b.balance === null) continue;
      if (b.moved !== null && b.balance === a.balance + b.moved) down++;
      if (a.moved !== null && a.balance === b.balance + a.moved) up++;
    }
  return up > down;
}

/** The account a table is about, for one that was loaded from a company's own page and does not say. */
export type AccountHere = { company: string; bank: string; last4: string };

/** Opens a table of transactions. */
export function openTable(text: string, here?: AccountHere): MailFile & { listed: Listed[] } {
  const all = parse(text),
    found = tableIn(all);
  if (!found) throw new BadFile("That table has no transactions in it.");
  const { at, heads } = found,
    data = all.slice(at + 1).map((cells, i) => ({ cells, position: i + 1 })),
    all_ = (c: Column) => heads.flatMap((h, i) => (h.column === c ? [i] : [])),
    cell = (cells: string[], c: Column) =>
      all_(c)
        .map((i) => cells[i] ?? "")
        .find(Boolean) ?? "";
  if (!data.length) throw new BadFile("That table has headings and no rows under them.");
  if (data.length > MAX_EMAILS) throw new BadFile("That table has over 5,000 rows. Split it first.");

  // A column called "Transaction" may say which way the money went, or what it was for. Its words decide.
  const kinds = data.map((d) => cell(d.cells, "kind")).filter(Boolean);
  if (kinds.length && kinds.filter((k) => direction(k) !== null).length < kinds.length / 2)
    heads.forEach((h) => {
      if (h.column === "kind") h.column = all_("about").length ? undefined : "about";
    });

  // What the lines above the table say about every row: the account, the bank and whose account it is.
  const above = labelled(
      all
        .slice(0, at)
        .map((r) => r.filter(Boolean))
        .map((r) => (r.length > 1 && !r[0].includes(":") ? `${r[0]}: ${r.slice(1).join(" ")}` : r.join(" ")))
        .join("\n"),
    ),
    said = (c: Column) => above.find((l) => l.value && columnOf(l.label) === c)?.value ?? "",
    top = {
      account: said("account") || (here ? here.last4 : ""),
      bank: said("bank") || (here ? here.bank : ""),
      company: said("company") || (here ? here.company : ""),
    },
    lacks = (["account", "bank"] as const).filter((c) => !all_(c).length && !top[c]);
  if (lacks.length)
    throw new BadFile(
      `This table does not say ${lacks.map((c) => (c === "bank" ? "which bank" : "which account")).join(" or ")} its transactions are at. Add a column called ${lacks.map((c) => (c === "bank" ? "Bank" : "Account")).join(" and one called ")}, or choose its account on the page of its company.`,
    );

  const signed = !all_("kind").length && !all_("moneyIn").length && !all_("moneyOut").length,
    minus = (said: string) => /^(?:[^\d(]*[-−]|\()/.test(said.trim()) || /-$/.test(said.trim());
  if (signed && !data.some((d) => minus(cell(d.cells, "amount")) || direction(cell(d.cells, "amount"))))
    throw new BadFile(
      "This table does not say whether money came in or went out. Add a column called Type with Credit or Debit in it, or one column for money in and one for money out.",
    );

  const months = monthFirst(data.map((d) => cell(d.cells, "time"))),
    /** The start of a day in either reading, so that `readTime` picks the one the whole column has. */
    timeOf = (cells: string[]) => {
      const says = all_("time")
          .map((i) => cells[i] ?? "")
          .filter(Boolean),
        day = says.find((s) => /\d.*\d{2}/.test(s) && !/^\d{1,2}:\d{2}/.test(s)) ?? "",
        clock = says.find((s) => /^\d{1,2}:\d{2}/.test(s)),
        swap = months ? day.replace(/^(\d{1,2})([-/.])(\d{1,2})/, "$3$2$1") : day;
      return readTime(clock && !/\d:\d{2}/.test(swap) ? `${swap} ${clock}` : swap)?.at ?? null;
    },
    rows = data.map(({ cells, position }): Row => {
      const into = parseAmount(cell(cells, "moneyIn")),
        out = parseAmount(cell(cells, "moneyOut")),
        one = parseAmount(cell(cells, "amount").replace(/[-−()]/g, "")),
        way = direction(cell(cells, "kind")) ?? (signed ? (minus(cell(cells, "amount")) ? "debit" : "credit") : null),
        left = parseBalance(cell(cells, "balance"));
      return {
        position,
        cells,
        at: timeOf(cells),
        account: `${cell(cells, "bank")}|${cell(cells, "account")}`,
        moved: into.ok
          ? into.kobo
          : out.ok
            ? -out.kobo
            : one.ok && way
              ? way === "debit"
                ? -one.kobo
                : one.kobo
              : null,
        balance: left.ok ? left.kobo : null,
      };
    }),
    turned = newestFirst(rows),
    inTime = turned ? rows.toReversed() : rows,
    // In a table that is in no order, a row's place says nothing about which of two came first.
    ordered = inTime.every((r, i) => !i || !r.at || !inTime[i - 1].at || r.at >= inTime[i - 1].at!),
    place = new Map(inTime.map((r, i) => [r, ordered ? i + 1 : 0])),
    same = new Map<string, number>(),
    file: MailFile & { listed: Listed[] } = { format: "table", emails: [], broken: [], listed: [] };

  for (const r of rows) {
    const { cells } = r,
      lines = heads.flatMap(({ heading, column }, i) => {
        const value = cells[i] ?? "";
        if (!value) return [];
        // An empty side of "Money in" and "Money out" is often written as 0.00.
        if ((column === "moneyIn" || column === "moneyOut") && zero(value)) return [];
        return [`${heading || `Column ${i + 1}`}: ${value}`];
      }),
      amount = cell(cells, "amount"),
      whole = [
        ...(all_("bank").length || !top.bank ? [] : [`Bank: ${top.bank}`]),
        ...(all_("account").length || !top.account ? [] : [`Account: ${top.account}`]),
        ...lines,
        ...(signed && amount && !direction(amount)
          ? [`Type: ${minus(amount) ? "Debit, because of the minus sign" : "Credit, because there is no minus sign"}`]
          : []),
      ].join("\n"),
      total = !r.at && !cell(cells, "reference") && cells.some((c) => TOTAL.test(c)),
      before = same.get(whole) ?? 0,
      about = cell(cells, "about");
    if (total) {
      file.broken.push({ position: r.position, why: "This line is a total or a balance, not a transaction." });
      continue;
    }
    same.set(whole, before + 1);
    file.emails.push({
      position: r.position,
      // Two rows can be the same in every way and still be two payments. The number keeps both, so a person can tell.
      messageId: before && !cell(cells, "reference") ? `same-row-${before + 1}` : null,
      from: cell(cells, "bank") || top.bank,
      to: null,
      subject: about || cell(cells, "reference") || "Transaction",
      sentAt: r.at,
      html: false,
      body: whole,
      row: place.get(r)!,
    });
    const company = cell(cells, "company") || top.company,
      last4 = /(\d{4})\D*$/.exec((cell(cells, "account") || top.account).replace(/\s/g, ""))?.[1],
      bank = cell(cells, "bank") || top.bank;
    if (company && last4 && bank && !file.listed.some((l) => l.last4 === last4 && l.bank === bank))
      file.listed.push({ company, bank, last4, opening: null, openedOn: null, floor: null, large: null });
  }
  if (!file.emails.length) throw new BadFile("That table has no transactions in it.");
  return file;
}
