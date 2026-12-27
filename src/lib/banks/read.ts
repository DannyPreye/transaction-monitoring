import { addressOf, insideForward, isFrom, readable, type Email } from "../mail";
import { parseAmount, parseBalance, type Direction, type Kobo } from "../money";
import { moment, parseBankTime } from "../time";
import { ANY_BANK, BANKS } from "./index";
import type { Bank } from "./types";

/** What an alert email says. Anything it does not say, or that cannot be read, stays empty. */
export type Parts = {
  bank: string | null;
  last4: string | null;
  kind: Direction | null;
  amount: Kobo | null;
  occurredAt: Date | null;
  reference: string | null;
  about: string | null;
  /** The other party, only when the email gives a name and not just a purpose. */ party: string | null;
  balance: Kobo | null;
};
export type Whole = Parts & {
  bank: string;
  last4: string;
  kind: Direction;
  amount: Kobo;
  occurredAt: Date;
  reference: string;
};

/** Why an email waits for a person. The first four come from reading it, the others from comparing it with the records. */
export type HoldReason = "sender" | "currency" | "amount" | "status" | "details" | "account" | "early" | "conflict";
export type Reading = { forwardedBy: string | null; parts: Parts } & (
  | { result: "alert" }
  | { result: "failed"; why: string }
  | { result: "held"; reason: HoldReason; why: string }
  | { result: "notice"; why: string }
);

const squash = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, "")
    .replace(/\s+/g, " ")
    .trim();

export type Line = {
  label: string;
  /** Where the label itself is in the text. */ labelAt: number;
  labelLength: number;
  value: string;
  /** Where the value is in the text. */ at: number;
};
/** "Label: value" lines, in order, and where each one is. A label with nothing after it takes the next line. */
export function labelled(text: string): Line[] {
  const split = (l: string) => /^([^:\t]{1,40}?)\s*[:\t]\s*(.*)$/.exec(l),
    lines: { text: string; at: number }[] = [],
    out: Line[] = [];
  let at = 0;
  for (const raw of text.split("\n")) {
    const lead = /^[>\s*•·|-]+/.exec(raw)?.[0].length ?? 0;
    lines.push({ text: raw.slice(lead).trimEnd(), at: at + lead });
    at += raw.length + 1;
  }
  lines.forEach((line, i) => {
    const m = split(line.text);
    if (!m) return;
    const own = { text: m[2], at: line.at + m[0].length - m[2].length },
      next = lines.slice(i + 1).find((l) => l.text),
      value = own.text || !next || split(next.text) ? own : next;
    out.push({ label: squash(m[1]), labelAt: line.at, labelLength: m[1].length, value: value.text, at: value.at });
  });
  return out;
}
/** Finds the lines that carry one of these labels. */
export const under = (lines: Line[], names: string[] | undefined) => {
  const want = new Set((names ?? []).map(squash));
  return lines.filter((l) => want.has(l.label));
};

type Found = { value: string | null; clash: boolean };
const NOTHING =
  /^(?:n\/?a|nil|none|null|unavailable|unknown|not (?:available|provided|stated)|unreadable|-+|\?+)?\.?$/i;

const DEBIT = /\b(?:debit(?:ed)?|dr|withdrawal|withdrawn)\b/i,
  CREDIT = /\b(?:credit(?:ed)?|cr|deposit(?:ed)?)\b/i;
/** Which way the money went, only when the words point one way. */
function direction(said: string): Direction | null {
  const out = DEBIT.test(said),
    into = CREDIT.test(said);
  return out === into ? null : out ? "debit" : "credit";
}

const FAILED =
    /\b(?:fail(?:ed|ure)?|declined|unsuccessful|rejected|cancell?ed|aborted|not (?:completed|processed|successful))\b/i,
  DONE = /\b(?:success(?:ful)?|completed?|posted|approved|processed|settled|ok)\b/i,
  NOT_MOVED =
    /\b(?:no funds were (?:debited|credited|moved)|(?:was|has|have) not been (?:debited|credited)|was not (?:debited|credited))\b/i;

const LEGAL =
  /\b(?:ltd|limited|plc|inc|llc|llp|nig|nigeria|enterprises?|ventures|holdings|group|company|& sons|& co)\b\.?/i;
/**
 * The other party's name. "Transfer to XYZ Suppliers" names one. "Transfer to Warehouse rent" only gives a purpose:
 * names are written with capitals on every word, purposes are not.
 */
export function partyIn(about: string | null) {
  if (!about) return null;
  const who = about
    .replace(/^(?:transfer|payment|trf|nip|pos|deposit|inflow|received)\s*(?:to|from|-|:)\s*/i, "")
    .trim();
  const words = who.split(/\s+/).filter((w) => /[a-z]/i.test(w) && !/^(?:and|of|the|for|to|&)$/i.test(w));
  const titled = words.length > 1 && words.every((w) => /^[^a-z]*[A-Z]/.test(w)) && /[a-z]/.test(who);
  return who && (titled || LEGAL.test(who)) ? who.slice(0, 120) : null;
}
/** What to call the other side of a payment when it has no name: "Warehouse rent". */
export const purposeOf = (about: string | null) =>
  about?.replace(/^(?:transfer|payment|trf|nip|received)\s*(?:to|from)\s*/i, "").trim() || null;

const said = (v: string | null) => (v ? `“${v.length > 60 ? `${v.slice(0, 57)}…` : v}”` : "nothing");

const DAY = 24 * 60 * 60_000;
/**
 * An alert is sent after its payment. A value date can be some days ahead, so a month is allowed, but a later date is
 * wrong, however good it looks. An export can itself be dated ahead of today, so today only rules out the absurd.
 */
export function dateProblem(when: Date, sentAt: Date | null) {
  if (sentAt && when.getTime() > sentAt.getTime() + 31 * DAY)
    return `It is dated ${moment(when)}, long after the email was sent on ${moment(sentAt)}.`;
  return when.getTime() > Date.now() + 366 * DAY ? `It is dated ${moment(when)}, more than a year from now.` : null;
}

/** Reads one email. Every rule here is ordinary code: AI is never asked what an email says. */
export function readAlert(email: Pick<Email, "from" | "subject" | "html" | "body" | "sentAt">): Reading {
  const outer = readable(email),
    inside = insideForward(outer),
    from = inside?.from ?? email.from,
    subject = (inside ? inside.subject || email.subject.replace(/^(?:\s*(?:fwd?|re):\s*)+/i, "") : email.subject).slice(
      0,
      500,
    ),
    text = inside?.text ?? outer,
    forwardedBy = inside ? addressOf(email.from) : null;
  const known = BANKS.find((b) => b.domains.some((d) => isFrom(from, d))),
    bank: Bank = known ?? ANY_BANK,
    lines = labelled(text);

  const get = (names: string[] | undefined): Found => {
    const values = under(lines, names).map((l) => l.value),
      different = new Set(values.map((v) => v.replace(/\s+/g, " ").toLowerCase()));
    return { value: values[0] ?? null, clash: different.size > 1 };
  };
  const L = bank.labels,
    account = get(L.account),
    kindLine = get(L.kind),
    into = get(L.moneyIn),
    out = get(L.moneyOut),
    plainAmount = get(L.amount),
    time = get(L.time),
    about = get(L.about),
    reference = get(L.reference),
    balance = get(L.balance),
    status = get(L.status);

  const parts: Parts = {
    bank: known?.id ?? null,
    last4: null,
    kind: null,
    amount: null,
    occurredAt: null,
    reference: null,
    about: about.value && !NOTHING.test(about.value) ? about.value.replace(/\s+/g, " ").slice(0, 300) : null,
    party: null,
    balance: null,
  };
  parts.party = partyIn(parts.about);
  const done = { forwardedBy, parts };

  // An email with no amount, type or reference line is not about a transaction, whoever sent it.
  const isAlert = [kindLine, into, out, plainAmount, reference].some((f) => f.value !== null);
  if (!isAlert)
    return {
      ...done,
      result: "notice",
      why: known ? `A notice from ${known.name}. It has no transaction in it.` : "It has no transaction in it.",
    };

  const wrong: { reason: HoldReason; why: string }[] = [],
    hold = (reason: HoldReason, why: string) => wrong.push({ reason, why });

  if (!known) hold("sender", `It was sent by ${addressOf(from) || "an unknown address"}, which is not a bank we know.`);

  const digits = /(\d{4})\D*$/.exec(account.value?.replace(/\s/g, "") ?? "");
  if (digits && !account.clash) parts.last4 = digits[1];
  else
    hold(
      "details",
      account.clash ? "It names two different accounts." : `Its account number reads ${said(account.value)}.`,
    );
  const inSubject = /\*+\s?(\d{4})\b/.exec(subject)?.[1];
  if (parts.last4 && inSubject && inSubject !== parts.last4)
    hold("details", `Its subject is about account ${inSubject}, but the message says ${parts.last4}.`);

  const bySubject = direction(subject);
  if (kindLine.value !== null) parts.kind = kindLine.clash ? null : direction(kindLine.value);
  else if ((into.value !== null) !== (out.value !== null)) parts.kind = into.value !== null ? "credit" : "debit";
  if (!parts.kind) hold("details", "It does not say clearly whether money came in or went out.");
  else if (bySubject && bySubject !== parts.kind)
    hold("details", `Its subject says ${bySubject}, but the message says ${parts.kind}.`);

  const money = kindLine.value !== null || plainAmount.value !== null ? plainAmount : into.value !== null ? into : out;
  if (money.clash || (into.value !== null && out.value !== null)) hold("amount", "It gives two different amounts.");
  else if (money.value === null) hold("amount", "It does not give an amount.");
  else {
    const a = parseAmount(money.value);
    if (a.ok) parts.amount = a.kobo;
    else if (a.why === "currency") hold("currency", `Its amount is ${said(money.value)}. Only naira can be recorded.`);
    else if (a.why === "not-positive") hold("amount", `Its amount is ${said(money.value)}, which is not above zero.`);
    else if (a.why === "too-large") hold("amount", `Its amount is ${said(money.value)}, over ₦1 trillion.`);
    else hold("amount", `Its amount cannot be read. It says ${said(money.value)}.`);
  }

  const when = time.value && !time.clash ? parseBankTime(time.value) : null,
    late = when && dateProblem(when, email.sentAt);
  if (when && !late) parts.occurredAt = when;
  else
    hold(
      "details",
      late || (time.clash ? "It gives two different dates." : `Its date and time read ${said(time.value)}.`),
    );

  const ref = reference.value?.replace(/\s+/g, "").toUpperCase() ?? "";
  if (!reference.clash && !NOTHING.test(ref) && /^[A-Z0-9][A-Z0-9/._-]{1,63}$/.test(ref)) parts.reference = ref;
  else
    hold(
      "details",
      reference.clash
        ? "It gives two different references."
        : "It has no reference, so copies of it could not be spotted.",
    );

  if (balance.value && !balance.clash) {
    const b = parseBalance(balance.value);
    if (b.ok) parts.balance = b.kobo;
  }

  const failed = status.value !== null ? FAILED.test(status.value) : FAILED.test(subject) || NOT_MOVED.test(text);
  if (!failed && status.value !== null && !DONE.test(status.value))
    hold("status", `Its status is ${said(status.value)}, so we cannot tell whether the money moved.`);

  if (wrong.length) {
    const order: HoldReason[] = ["sender", "currency", "amount", "status", "details"],
      first = [...wrong].sort((a, b) => order.indexOf(a.reason) - order.indexOf(b.reason));
    return { ...done, result: "held", reason: first[0].reason, why: first.map((w) => w.why).join(" ") };
  }
  if (failed) {
    const why = (status.value ?? "")
      .replace(/^\W*(?:failed|declined|unsuccessful|rejected|cancell?ed)\W*/i, "")
      .split(/[.\n]/)[0]
      .trim();
    return { ...done, result: "failed", why: why ? why[0].toUpperCase() + why.slice(1) : "The bank gave no reason" };
  }
  return { ...done, result: "alert" };
}

/** The number at the end of a reference. Breaks ties between transactions in the same minute: TXN079 before TXN081. */
export function orderOf(reference: string) {
  const n = /(\d{1,15})\D*$/.exec(reference);
  return n ? Number(n[1]) : null;
}
