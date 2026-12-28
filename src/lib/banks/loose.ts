import { OTHER_CURRENCIES, parseAmount } from "../money";
import { onlyADay, parseBankTime } from "../time";
import { BECAUSE, LABELS, TOTALS, type Part } from "./labels";
import { direction, labelled, squash, type Line } from "./lines";
import { ENDED, ENDED_PATTERN, endingOf, isEnding } from "./outcome";

/*
 * Reading an alert whose layout nobody has described. Labels are looked for at the start of lines first, then inside
 * them, and last in ordinary sentences. Only what is clearly there is taken. What is missing stays missing, and the
 * email waits for a person.
 */
const ALL = Object.values(LABELS).flat(),
  KNOWN: ReadonlyMap<string, Part> = new Map(
    (Object.entries(LABELS) as [Part, string[]][]).flatMap(([part, names]) => names.map((n) => [squash(n), part])),
  ),
  NAMES = Object.fromEntries(Object.entries(LABELS).map(([part, names]) => [part, names.map(squash)])) as Record<
    Part,
    string[]
  >,
  REASONS = BECAUSE.map(squash),
  WITH_CHARGES = TOTALS.map(squash),
  /** The labels that are known, and "Withdrawal declined" and the like. */
  WITH_ENDINGS: ReadonlyMap<string, Part> = new Map([
    ...[...ENDED].map(([label, { plain }]): [string, Part] => [label, KNOWN.get(plain)!]),
    ...KNOWN,
  ]);
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "[ \\t]+");
/** Finds a label and what is in front of it. Longer labels come first, so "Transaction Date" is not cut at "Date". */
const SPLITTER = new RegExp(
  `(^[ \\t>*•·|-]*|(?<![ \\t])(?:[ \\t]*[|;][ \\t]*|,?[ \\t]+))(?:${[...ALL]
    .sort((a, b) => b.length - a.length)
    .map(escaped)
    .join("|")}|${ENDED_PATTERN})[ \\t]*:`,
  "gim",
);
/**
 * Starts a new line in front of every label that comes after another one on the same line, or after a full stop.
 * "Beneficiary account: 1234" is left alone: that is somebody else's account. Lengths stay the same, so positions do.
 */
const apart = (text: string) =>
  text.replace(SPLITTER, (all, gap: string, at: number) => {
    const line = text.slice(text.lastIndexOf("\n", at - 1) + 1, at);
    return line.trim() && (/[|;]/.test(gap) || /[:\t]|[.!?]$/.test(line))
      ? `\n${" ".repeat(gap.length - 1)}${all.slice(gap.length)}`
      : all;
  });

const MONEY = String.raw`(?<![A-Za-z\d])((?:NGN|${OTHER_CURRENCIES}|=N=|[₦$€£N])\s?\d[\d,]*(?:\.\d{1,2})?)`,
  DAY = String.raw`\d{1,2}(?:st|nd|rd|th)?[-/. ](?:\d{1,2}|[A-Za-z]{3,9})[-/., ]+\d{4}|\d{1,2}-[A-Za-z]{3}-\d{2}|[A-Za-z]{3,9} \d{1,2}(?:st|nd|rd|th)?,? \d{4}|\d{4}-\d{2}-\d{2}`,
  CLOCK = String.raw`\d{1,2}:\d{2}(?::\d{2})?(?:\s?[AP]M)?(?:\s?\(?(?:WAT|GMT|UTC)(?:[+-]\d{1,2}(?::?\d{2})?)?\)?)?`;
const said = (pattern: string) => new RegExp(pattern, "gi");
/** What a sentence says: "Your account ****1234 has been credited with NGN 5,000.00 on 27-Dec-2026 at 10:45 AM." */
const SAID = {
  account: said(
    // Not "beneficiary account 1234", nor "to account 1234".
    String.raw`(?<!\b(?:beneficiary|recipient|receiver|sender|destination|source|other|their|to|into|from)(?:['’]s)?\s+)\b(?:account|acct|a\/c)\b(?:\s+(?:number|no\.?|ending|in|with|is))*[ :#]*[*x•.\d-]*?(\d{4})(?![\d,]|\.\d)`,
  ),
  moved: said(
    String.raw`\b(credited|debited)\b(?:\s+(?:with|by|for|in))?(?:\s+(?:the\s+|an\s+)?(?:sum|amount)\s+of)?\s+${MONEY}`,
  ),
  passive: said(String.raw`${MONEY}\s+(?:has\s+been|have\s+been|was|is)\s+(credited|debited)\b`),
  of: said(String.raw`\b(credit|debit|deposit|withdrawal)\s+of\s+${MONEY}`),
  time: said(String.raw`\b(?:on|at|dated)\s+((?:${DAY})(?:,?\s+(?:at\s+)?${CLOCK})?)`),
  balance: said(
    String.raw`\bbalance\b(?:\s+(?:is|now|of|stands|at))*\s*:?\s*((?:NGN|₦|N)\s?[-−]?\d[\d,]*(?:\.\d{1,2})?)`,
  ),
  reference: said(
    String.raw`\b(?:ref(?:erence)?|txn\s+id|transaction\s+id)\b(?:\s+(?:is|no\.?|number))*\s*[:#]?\s*((?=[A-Z/_-]*\d)[A-Z0-9][A-Z0-9/_-]{2,})`,
  ),
  kind: said(String.raw`\b(credit|debit)\s+(?:alert|transaction|notification|advice)\b`),
};
type Said = { value: string; at: number; length: number };
const part = (m: RegExpExecArray, group: number): Said => ({
  value: m[group],
  at: m.index + m[0].lastIndexOf(m[group]),
  length: m[group].length,
});
const every = (text: string, pattern: RegExp) => [...text.matchAll(pattern)];
/** The one thing the sentences say, or nothing when they say several. */
function only<T>(found: T[], what: (x: T) => string): T | null {
  return found.length && new Set(found.map((f) => what(f).toLowerCase())).size === 1 ? found[0] : null;
}
const one = (text: string, pattern: RegExp) =>
  only(
    every(text, pattern).map((m) => part(m, 1)),
    (s) => s.value,
  );
/** An amount and the word that says which way it went. */
const moved = (text: string) =>
  only(
    [
      ...every(text, SAID.moved).map((m) => ({ word: part(m, 1), sum: part(m, 2) })),
      ...every(text, SAID.passive).map((m) => ({ word: part(m, 2), sum: part(m, 1) })),
      ...every(text, SAID.of).map((m) => ({ word: part(m, 1), sum: part(m, 2) })),
    ],
    (x) => `${direction(x.word.value)} ${x.sum.value.replace(/\s/g, "")}`,
  );

const onlyClock = new RegExp(`^${CLOCK}$`, "i");
/** Where the sentence ends: "BC-00123. Your balance is NGN 5.00" gives "BC-00123". */
const cut = (l: Line): Line => {
  const value = l.value.replace(/[.;](?:\s.*)?$/, "").trimEnd();
  return value ? { ...l, value } : l;
};
const tidy = (v: string) =>
  v
    .replace(/\s+at\s+/i, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Alerts are short. Anything longer is only read line by line, so no email can keep the app busy. */
const LONGEST = 10_000;
const NAMING: Part[] = ["about", "party", "payer", "payee"];
/**
 * "Withdrawal declined: ₦5,000.00" is an amount and a status. "Payment declined: insufficient funds" is only a status.
 * Both become lines with labels of their own, and still point at the words they came from.
 */
function opened(l: Line, text: string): Line[] {
  const its = KNOWN.has(l.label) ? undefined : ENDED.get(l.label);
  if (!its) return [l];
  const label = text.slice(l.labelAt, l.labelAt + l.labelLength).toLowerCase(),
    placed = (words: string) => l.labelAt + Math.max(0, label.indexOf(words.split(" ")[0])),
    status = (value: string, length: number): Line => ({
      label: "status",
      labelAt: placed(its.word),
      labelLength: its.word.length,
      value,
      at: placed(its.word),
      length,
    }),
    a = parseAmount(l.value);
  if (a.ok || a.why !== "unreadable")
    return [
      { ...l, label: its.plain, labelAt: placed(its.noun), labelLength: its.noun.length },
      status(its.word, its.word.length),
    ];
  // Without a colon it is a heading, and the next line has nothing to do with it.
  if (/\n/.test(text.slice(l.labelAt + l.labelLength, l.at))) return [];
  if (endingOf(its.word) === "done" || /^(?:no|none|nil|false|n\/?a|0)\b/i.test(l.value)) return [];
  const until = l.at + l.value.length;
  return [status(text.slice(placed(its.word), until), until - placed(its.word))];
}
/** An email without what its payment was for, and without names. Whoever made the payment can write anything there. */
export function withoutNotes(text: string) {
  let left = text.slice(0, LONGEST);
  for (const l of labelled(apart(left), KNOWN))
    if (!REASONS.includes(l.label) && NAMING.some((part) => NAMES[part].includes(l.label)))
      left = left.slice(0, l.at) + " ".repeat(l.value.length) + left.slice(l.at + l.value.length);
  return left;
}
export function linesOf(text: string): Line[] {
  if (text.length > LONGEST) return labelled(text).filter((l) => l.value.trim());
  const lines = labelled(apart(text), WITH_ENDINGS)
      .filter((l) => l.value.trim())
      .flatMap((l) => opened(l, text))
      // A name may have a full stop in it.
      .map((l) => (NAMING.some((part) => NAMES[part].includes(l.label)) ? l : cut(l))),
    inside = (l: Line) => /[^\s>*•·|-]/.test(text.slice(text.lastIndexOf("\n", l.labelAt - 1) + 1, l.labelAt)),
    out: Line[] = [],
    /** Lines with one of these labels. At the start of a line beats inside one, and then the first label in the list. */
    under = (part: Part) => {
      const names = NAMES[part],
        mine = lines.filter((l) => names.includes(l.label)),
        front = mine.filter((l) => !inside(l));
      return (front.length ? front : mine).sort((a, b) => names.indexOf(a.label) - names.indexOf(b.label));
    },
    /** Keeps the best label. If it appears twice, both stay, so a contradiction is still seen. */
    keep = (part: Part, fits: (l: Line) => boolean = () => true) => {
      const mine = under(part).filter(fits),
        best = mine.filter((l) => l.label === mine[0].label);
      out.push(...best);
      return best.length > 0;
    },
    add = (part: Part, s: Said | null) =>
      s &&
      out.push({
        label: NAMES[part][0],
        labelAt: s.at,
        labelLength: s.length,
        value: tidy(s.value),
        at: s.at,
        length: s.length,
      });

  if (!keep("account", (l) => /\d/.test(l.value))) add("account", one(text, SAID.account));

  const money = (l: Line) => {
      const a = parseAmount(l.value);
      return a.ok || a.why !== "unreadable";
    },
    /** "Deposit received: unavailable" names an amount, and says that nobody knows it. */
    unknown = (l: Line) => !/\d/.test(l.value) && !/^(?:yes|no)$/i.test(l.value.trim()),
    way = keep("kind", (l) => direction(l.value) !== null),
    given = !way && [keep("moneyIn", money), keep("moneyOut", money)].some(Boolean),
    named = !way && !given && [keep("moneyIn", unknown), keep("moneyOut", unknown)].some(Boolean);
  if (!given && !named) {
    const told = moved(text),
      // "Type: Debit" and "Amount debited: ₦5.00": the type tells which of the two labels has the amount.
      side = way && under(direction(out.at(-1)!.value) === "credit" ? "moneyIn" : "moneyOut").find(money),
      amount = keep("amount") ? out.at(-1)! : side ? { ...side, label: NAMES.amount[0] } : null,
      mark = amount && /\b(?:CR|DR|credit|debit)\b\.?\)?$/i.exec(amount.value);
    if (!amount) add("amount", told?.sum ?? null);
    else if (side && amount.at === side.at) out.push(amount);
    if (!way)
      add(
        "kind",
        mark
          ? { value: mark[0], at: amount.at + mark.index, length: mark[0].length }
          : (told?.word ?? one(text, SAID.kind)),
      );
  }
  keep("currency", (l) => /^[A-Za-z₦$£€ ]{1,20}$/.test(l.value));

  // The day and the clock are often on lines of their own.
  const times = under("time"),
    whole = times.find((l) => parseBankTime(tidy(l.value))),
    day = times.find((l) => onlyADay(l.value)),
    clock = times.find((l) => onlyClock.test(l.value));
  if (whole) out.push({ ...whole, value: tidy(whole.value), length: whole.value.length });
  else if (day && clock) out.push({ ...day, value: `${day.value} ${clock.value}`, length: day.value.length });
  else if (day) out.push(day);
  else if (times.length) out.push(times[0]);
  else add("time", one(text, SAID.time));

  keep("about");
  for (const who of ["party", "payer", "payee"] as const) keep(who);
  if (!keep("reference", (l) => !NO_REFERENCE.test(l.value))) add("reference", one(text, SAID.reference));
  if (!keep("balance")) add("balance", one(text, SAID.balance));
  // Every status counts: when two of them disagree, somebody has to look. The vaguer labels only when they say one.
  const typed = lines.filter((l) => NAMES.kind.includes(l.label) && isEnding(l.value)),
    statuses = lines.filter((l) => NAMES.status.includes(l.label));
  out.push(
    ...statuses.filter((l) => !VAGUE.test(l.label) || endingOf(l.value) !== null),
    ...typed
      .filter((l) => endingOf(l.value) === "failed" || (endingOf(l.value) === "unclear" && direction(l.value) !== null))
      .map((l) => ({ ...l, label: NAMES.status[0] })),
    ...lines.filter((l) => REASONS.includes(l.label)).map((l) => ({ ...l, label: "because" })),
    ...lines.filter((l) => WITH_CHARGES.includes(l.label) && money(l)).map((l) => ({ ...l, label: "with charges" })),
  );
  keep("bank");
  return out;
}
/** What banks write when there is no reference. */
const NO_REFERENCE = /^(?:0+|n\/?a|nil|none|null|-+)$/i,
  VAGUE = /result|outcome|response/;
