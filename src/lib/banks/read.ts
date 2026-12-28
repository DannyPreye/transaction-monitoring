import { addressOf, insideForward, isFrom, readable, type Email } from "../mail";
import { parseAmount, parseBalance, type Direction, type Kobo } from "../money";
import { dayOf, moment, readTime } from "../time";
import { isCalled } from ".";
import { LABELS, type Part } from "./labels";
import { direction, squash } from "./lines";
import { linesOf, withoutNotes } from "./loose";
import { outcomeOf } from "./outcome";
import { standIn } from "./stand-in";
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
  /** The bank gave no reference, so the app made this one. */ made?: boolean;
  /** For a row from a table: its place in it, oldest first. */ place?: number;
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
export type Reading = {
  forwardedBy: string | null;
  /** Who the alert says it is from. For a forwarded one, that is the sender inside it. */ sender: string;
  parts: Parts;
  /** Why the payment failed, when the bank says that it did, whatever else is unclear about the email. */ failed:
    string | null;
  /** The mailbox it came from could not confirm who sent it, so it may be a fake. */ unproven?: boolean;
} & (
  | { result: "alert" }
  | { result: "failed"; why: string }
  | { result: "held"; reason: HoldReason; why: string }
  | { result: "notice"; why: string }
);

type Found = { value: string | null; clash: boolean };
/** "Debit: 0.00, Credit: 5,000.00" is one amount, not two. */
function sides(into: Found, out: Found): [Found, Found] {
  const none = { value: null, clash: false },
    empty = (f: Found) => f.value !== null && (NOTHING.test(f.value) || /^(?:NGN|₦|N)?\s*0+(?:\.0+)?$/i.test(f.value));
  return into.value !== null && out.value !== null && empty(into) !== empty(out)
    ? [empty(into) ? none : into, empty(out) ? none : out]
    : [into, out];
}
const STATUS = new Set(LABELS.status.map(squash)),
  ALSO_SAYS =
    /^\s*an?\s+(credit|debit)\s+(?:transaction|entry|transfer)\s+(?:has\s+(?:been|occurred)|was|occurred)\b/im;
const NAIRA = /^(?:ngn|₦|=?n=?|(?:nigerian )?nairas?)$/i;
const NOTHING =
  /^(?:n\/?a|nil|none|null|unavailable|unknown|not (?:available|provided|stated)|unreadable|-+|\?+)?\.?$/i;

const LEGAL =
  /\b(?:ltd|limited|plc|inc|llc|llp|nig|nigeria|enterprises?|ventures|holdings|group|company|& sons|& co)\b\.?/i;
/** Words that say what a payment was for. Without a legal form beside them, they name nobody. */
const PURPOSE =
  /\b(?:payments?|purchas(?:e|es|ing)|pos|atm|web|ussd|transfers?|trf|nip|neft|deposits?|withdrawals?|refunds?|reversals?|salar(?:y|ies)|wages|payroll|allowances?|bonus|rent|fuel|diesel|petrol|invoices?|inv|bills?|fees?|charges?|commission|levy|tax|vat|duty|loans?|interest|repayments?|insurance|premium|maintenance|repairs?|utilit(?:y|ies)|electricity|internet|airtime|subscription|stock|sales|proceeds|settlement|receipts?|balance|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i;
const PREFIX =
  /^(?:(?:transfer|payment|trf|nip|pos|web|deposit|inflow|received|refund|paid|purchase)\s*)+(?:to|from|by|at|-|:)\s*/i;
/**
 * The other party's name. "Transfer to Acme Suppliers" names one. "Transfer to Warehouse rent" only gives a purpose:
 * names are written with capitals on every word, purposes are not. Some banks put the parts between strokes, as in
 * "NIP/GTB/MARY OKAFOR/INV 22".
 */
export function partyIn(about: string | null) {
  if (!about) return null;
  const parts = about.split(/\s*[/|]\s*/),
    named = parts.length > 2 && parts.find((x) => /^[a-z.'&-]+(?: [a-z.'&-]+){1,5}$/i.test(x) && !PURPOSE.test(x));
  if (named) return named.trim().slice(0, 120);
  // "John Ade for rent" is John Ade. "Wages for December" is nobody.
  const who = about
    .replace(PREFIX, "")
    .replace(/\s+(?:for|being|ref|inv)\b.*$/i, "")
    .trim();
  const words = who.split(/\s+/).filter((w) => /[a-z]/i.test(w) && !/^(?:and|of|the|to|&)$/i.test(w));
  const titled =
    words.length > 1 && words.every((w) => /^[^a-z]*[A-Z]/.test(w)) && /[a-z]/.test(who) && !PURPOSE.test(who);
  return who && (titled || LEGAL.test(who)) ? who.slice(0, 120) : null;
}
const ROLE =
  /\b(?:suppliers?|vendors?|buyers?|customers?|contractors?|distributors?|merchants?|partners?|retailers?|wholesalers?|traders?|agents?|farmers?|sellers?|clients?|landlords?)$/i;
/** Who the other side is when the bank gives a role and no name: "Fuel supplier". */
export function roleIn(about: string | null) {
  const role = purposeOf(about)?.replace(/^.*\b(?:to|from)\s+/i, "");
  return role && ROLE.test(role) ? role[0].toUpperCase() + role.slice(1) : null;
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

/** What is read: an email, or one row of a table of transactions. */
export type Message = Pick<Email, "from" | "subject" | "html" | "body" | "sentAt"> & {
  /**
   * Set for a row from a table of transactions: its place in the table, oldest first. A row names its bank itself,
   * and whoever loaded the table vouches for it.
   */
  row?: number | null;
  unproven?: boolean;
};
/** The bank an address belongs to, if it is one of these. */
export const bankOf = (from: string, banks: Bank[]) => banks.find((b) => b.domains.some((d) => isFrom(from, d)));

/** Reads one email or one row. Every rule here is ordinary code: AI is never asked what an email says. */
export function readAlert(email: Message, /** The banks this portfolio knows. */ banks: Bank[]): Reading {
  const outer = readable(email),
    isRow = email.row != null,
    inside = isRow ? null : insideForward(outer),
    from = inside?.from ?? email.from,
    subject = (inside ? inside.subject || email.subject.replace(/^(?:\s*(?:fwd?|re):\s*)+/i, "") : email.subject).slice(
      0,
      500,
    ),
    text = inside?.text ?? outer,
    forwardedBy = inside ? addressOf(email.from) : null,
    lines = linesOf(text);

  const get = (part: Part): Found => {
    const names = new Set(LABELS[part].map(squash)),
      values = lines.filter((l) => names.has(l.label)).map((l) => l.value),
      different = new Set(values.map((v) => v.replace(/\s+/g, " ").toLowerCase()));
    return { value: values[0] ?? null, clash: different.size > 1 };
  };
  const account = get("account"),
    kindLine = get("kind"),
    [into, out] = sides(get("moneyIn"), get("moneyOut")),
    plainAmount = get("amount"),
    currency = get("currency"),
    time = get("time"),
    about = get("about"),
    reference = get("reference"),
    balance = get("balance"),
    because = lines.find((l) => l.label === "because")?.value ?? null,
    statuses = lines.filter((l) => STATUS.has(l.label)).map((l) => l.value),
    total = lines.find((l) => l.label === "with charges")?.value,
    named = isRow ? get("bank").value : null,
    known = isRow ? banks.find((b) => named && isCalled(b, named)) : bankOf(from, banks);

  const parts: Parts = {
    bank: known?.name ?? named,
    last4: null,
    kind: null,
    amount: null,
    occurredAt: null,
    reference: null,
    about: about.value && !NOTHING.test(about.value) ? about.value.replace(/\s+/g, " ").slice(0, 300) : null,
    party: null,
    balance: null,
    ...(isRow ? { place: email.row! } : {}),
  };
  const done = { forwardedBy, sender: from, parts, failed: null as string | null, unproven: !!email.unproven };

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

  if (isRow && !named) hold("details", "It does not name its bank.");
  else if (!isRow && !known)
    hold("sender", `It was sent by ${addressOf(from) || "an unknown address"}, which is not a bank we know.`);

  const digits = /(\d{4})\D*$/.exec(account.value?.replace(/\s/g, "") ?? "");
  if (digits && !account.clash) parts.last4 = digits[1];
  else
    hold(
      "details",
      account.clash ? "It names two different accounts." : `Its account number reads ${said(account.value)}.`,
    );
  const inSubject = isRow ? null : /\*+\s?(\d{4})\b/.exec(subject)?.[1];
  if (parts.last4 && inSubject && inSubject !== parts.last4) {
    hold("details", `Its subject is about account ${inSubject}, but the message says ${parts.last4}.`);
    parts.last4 = null;
  }

  const bySubject = isRow ? null : direction(subject);
  if (kindLine.value !== null) parts.kind = kindLine.clash ? null : direction(kindLine.value);
  else if ((into.value !== null) !== (out.value !== null)) parts.kind = into.value !== null ? "credit" : "debit";
  // Many banks only say it in the subject: "Credit Alert".
  else if (into.value === null) parts.kind = bySubject;
  if (!parts.kind) hold("details", "It does not say clearly whether money came in or went out.");
  else if (bySubject && bySubject !== parts.kind) {
    hold("details", `Its subject says ${bySubject}, but the message says ${parts.kind}.`);
    parts.kind = null;
  }

  // "Amount: NGN 5.00 CR", and "A credit transaction has been processed on your account."
  const mark = /\b(?:CR|DR|credit|debit)\b\.?\)?$/i.exec(plainAmount.value ?? "")?.[0],
    opening = isRow ? undefined : ALSO_SAYS.exec(text)?.[1];
  for (const [where, word] of [
    ["amount", mark],
    ["first line", opening],
  ] as const) {
    const way = word && direction(word);
    if (!way || !parts.kind || way === parts.kind) continue;
    hold("details", `Its type says ${parts.kind}, but its ${where} says ${way}.`);
    parts.kind = null;
  }

  // A name under a label of its own is the surest one. "Beneficiary" on a credit is the company itself.
  const other = [get("party"), ...(parts.kind ? [get(parts.kind === "credit" ? "payer" : "payee")] : [])].find(
    (f) => f.value && !f.clash && !NOTHING.test(f.value) && /[a-z]{2}/i.test(f.value),
  );
  parts.party = other?.value?.replace(/\s+/g, " ").slice(0, 120) ?? partyIn(parts.about);

  const money = kindLine.value !== null || plainAmount.value !== null ? plainAmount : into.value !== null ? into : out;
  if (money.clash || (into.value !== null && out.value !== null)) hold("amount", "It gives two different amounts.");
  else if (money.value === null) hold("amount", "It does not give an amount.");
  else if (currency.value && !NAIRA.test(currency.value.trim()))
    hold("currency", `Its amount is in ${currency.value.trim()}. Only naira can be recorded.`);
  else {
    // In a table, a minus sign or brackets only say that money went out, and its type says so already.
    const a = parseAmount(
      isRow && parts.kind === "debit" ? money.value.replace(/^\s*[-−(]\s*|\)\s*$/g, "") : money.value,
    );
    if (a.ok) {
      parts.amount = a.kobo;
      const whole = total ? parseAmount(total) : null;
      if (whole?.ok && whole.kobo !== a.kobo)
        hold("amount", `Its amount is ${said(money.value)} and its total is ${said(total!)}, so check how much moved.`);
    } else if (a.why === "currency")
      hold("currency", `Its amount is ${said(money.value)}. Only naira can be recorded.`);
    else if (a.why === "not-positive") hold("amount", `Its amount is ${said(money.value)}, which is not above zero.`);
    else if (a.why === "too-large") hold("amount", `Its amount is ${said(money.value)}, over ₦1 trillion.`);
    else hold("amount", `Its amount cannot be read. It says ${said(money.value)}.`);
  }

  const told = time.value && !time.clash ? readTime(time.value, inside?.sentAt ?? email.sentAt) : null,
    // With only a day in it, an email sent that same day tells the time as well. Otherwise the day is all there is.
    when = told?.dayOnly && !inside && email.sentAt && dayOf(email.sentAt) === dayOf(told.at) ? email.sentAt : told?.at,
    late = when && dateProblem(when, email.sentAt);
  if (when && !late) parts.occurredAt = when;
  else
    hold(
      "details",
      late || (time.clash ? "It gives two different dates." : `Its date and time read ${said(time.value)}.`),
    );

  if (balance.value && !balance.clash) {
    const b = parseBalance(balance.value);
    if (b.ok) parts.balance = b.kobo;
  }

  const ref = reference.value?.replace(/\s+/g, "").toUpperCase() ?? "",
    own = !ref && (known?.noRefs || isRow) ? standIn(parts) : null;
  if (!reference.clash && !NOTHING.test(ref) && /^[A-Z0-9][A-Z0-9/._-]{1,63}$/.test(ref)) parts.reference = ref;
  else if (own) Object.assign(parts, { reference: own, made: true });
  else
    hold(
      "details",
      reference.clash
        ? "It gives two different references."
        : NOTHING.test(ref)
          ? "It has no reference, so copies of it could not be spotted."
          : `Its reference reads ${said(reference.value)}, which is not one that can be compared with others.`,
    );

  // A row is in a bank's own list of what moved, unless it has a column that says otherwise.
  const outcome = outcomeOf({
    statuses,
    because,
    way: parts.kind,
    email: isRow ? null : { subject, about: parts.about, text: withoutNotes(text) },
    amount: money.value,
  });
  if (outcome?.ended === "failed") done.failed = outcome.reason ?? "The bank gave no reason";
  if (outcome?.ended === "unclear") hold("status", outcome.why);

  if (wrong.length) {
    const order: HoldReason[] = ["sender", "currency", "amount", "status", "details"],
      first = [...wrong].sort((a, b) => order.indexOf(a.reason) - order.indexOf(b.reason));
    return {
      ...done,
      result: "held",
      reason: first[0].reason,
      why: [...first.map((w) => w.why), ...(done.failed ? ["The bank says that it failed."] : [])].join(" "),
    };
  }
  if (done.failed) return { ...done, result: "failed", why: done.failed };
  return { ...done, result: "alert" };
}

/**
 * What puts payments from the same minute in order: their place in the table they came from, or else the number at
 * the end of the reference, so that 079 comes before 081.
 */
export function turnOf(p: Pick<Parts, "reference" | "made" | "place">) {
  // In a table that is in no order the place is 0, and says nothing.
  const n = p.place || (p.made ? null : /(\d{1,15})\D*$/.exec(p.reference ?? "")?.[1]);
  return n == null ? null : Number(n);
}
