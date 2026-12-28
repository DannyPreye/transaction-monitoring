import type { Direction } from "../money";
import { readTime } from "../time";

/*
 * Whether the money moved. Most alerts do not say, because it did. A bank that declined a payment, reversed it or is
 * still waiting for it may say so in a status line, in the type, in the label of the amount ("Withdrawal declined:
 * ₦5,000.00"), in the subject, or in a sentence of its own ("This transaction could not be completed").
 *
 * When the bank clearly says that it failed, it is a failed payment. When it is not clear, a person decides. A footer
 * such as "If your account was not debited, call us" says nothing about this payment, and is passed over.
 */
export type Ending = "failed" | "unclear" | "done";

const NOT = String.raw`not\s+(?:\w+ly\s+)?(?:completed|processed|successful|approved|honou?red|permitted|allowed|paid|settled|posted)`,
  BADLY = String.raw`(?:declined|failed|unsuccessful|rejected|refused|cancell?ed|aborted|${NOT})`,
  WAITING = String.raw`(?:pending|on\s+hold|reversed|returned|awaiting|scheduled|suspended|queued|under\s+review|in\s+progress|being\s+\w+ed)`,
  PAYMENT = "(?:transaction|payment|transfer|withdrawal|deposit|debit|credit|purchase|cheque|card|request|instruction)";

const FAILED = new RegExp(
    String.raw`\b(?:${BADLY}|fail(?:s|ure)?|unsuccessfully|could\s+not\s+be\s+\w+|insufficient\s+(?:funds|balance))\b`,
    "i",
  ),
  UNCLEAR = new RegExp(String.raw`\b(?:${WAITING}|revers(?:al|ing)|in\s+process|not\s+yet)\b`, "i"),
  DONE = /\b(?:success(?:ful(?:ly)?)?|completed?|posted|approved|processed|settled|confirmed|paid|ok)\b|^0{2,3}$/i;
/** What a few words such as "FAILED, insufficient funds" say. Nothing, when they say something else. */
export const endingOf = (said: string): Ending | null =>
  FAILED.test(said) ? "failed" : UNCLEAR.test(said) ? "unclear" : DONE.test(said) ? "done" : null;

/** Labels of an amount, and which plain label each one stands for. */
const AMOUNTS: Record<string, string> = {
    deposit: "deposit",
    credit: "credit",
    inflow: "inflow",
    lodgement: "lodgement",
    withdrawal: "withdrawal",
    debit: "debit",
    outflow: "outflow",
    payment: "amount",
    transfer: "amount",
    purchase: "amount",
    transaction: "amount",
    amount: "amount",
    "transaction amount": "amount",
  },
  // "Attempted" says that somebody tried, and not how it ended.
  WORDS =
    "declined,failed,unsuccessful,rejected,refused,cancelled,canceled,aborted,not completed,not processed,not successful,pending,on hold,reversed,returned,attempted,attempt,successful,completed,processed".split(
      ",",
    );
export type Ended = { /** The label without the word. */ plain: string; noun: string; word: string };
/** "Withdrawal declined" and "Failed withdrawal": labels that say how the payment ended as well. */
export const ENDED: ReadonlyMap<string, Ended> = new Map(
  Object.entries(AMOUNTS).flatMap(([noun, plain]) =>
    WORDS.flatMap((word): [string, Ended][] => [
      [`${noun} ${word}`, { plain, noun, word }],
      [`${word} ${noun}`, { plain, noun, word }],
    ]),
  ),
);
const any = (words: string[]) => `(?:${words.join("|").replace(/ /g, "[ \\t]+")})`;
/** The same labels, for finding them inside a line. */
export const ENDED_PATTERN = [
  [Object.keys(AMOUNTS).toReversed(), WORDS],
  [WORDS, Object.keys(AMOUNTS).toReversed()],
]
  .map(([a, b]) => `${any(a)}[ \\t]+${any(b)}`)
  .join("|");
/** A type that is only about how it ended, such as "Failed debit". A narration can say "Refund of failed transfer". */
export const isEnding = (type: string) =>
  new RegExp(String.raw`^(?:\W*(?:${BADLY}|${WAITING}|reversal|${PAYMENT}|pos|web|atm|of|dr|cr)\b\W*){1,5}$`, "i").test(
    type,
  );

/** "This payment", "Your transfer of ₦5.00", or the first word of a sentence. */
const THIS = String.raw`(?:^|[,:;]\s+|\b(?:this|the|your|an?|above)\s+(?:\S+\s+){0,4}?)${PAYMENT}\b(?!\s+(?:card|alert|notification|limit|service)s?\b)`,
  /** What may stand between it and its verb. "The payment that failed" is some other payment. */
  UP_TO = String.raw`(?:(?!\b(?:which|that|who|whose)\b).){0,160}?`,
  WE = String.raw`\b(?:we|bank)\s+`,
  IT = String.raw`(?:an?|the|this|your)\s+(?:\S+\s+){0,4}?${PAYMENT}\b`,
  AS_TITLE = String.raw`(?:\s+(?:alert|notification|notice|advice))?\W*$`;
const SAYS_FAILED = [
    String.raw`${THIS}${UP_TO}\b(?:(?:was|were|is|got|(?:has|have)\s+been)\s+(?:\w+ly\s+)?${BADLY}|(?:has|have)\s+not\s+been\s+(?:\w+ly\s+)?(?:completed|processed|approved|honou?red|successful))\b`,
    String.raw`${THIS}${UP_TO}\bfailed\b(?=\s*(?:[.,;:!()–—-]|$|(?:due|because|as|on|at|with|owing|since|and|for|to)\b))`,
    String.raw`${THIS}${UP_TO}\b(?:could|can|did)(?:\s*not|n['’]t)\s+(?:be\s+(?:completed|processed|made|effected|carried\s+out|honou?red|approved|executed)|go\s+through)\b`,
    String.raw`${WE}(?:(?:could|can|did)(?:\s*not|n['’]t)|(?:are|were|was|have\s+been)\s+unable\s+to)\s+(?:process|complete|make|effect|honou?r|carry\s+out|execute|approve)\s+${IT}`,
    String.raw`${WE}(?:have\s+|has\s+)?(?:declined|rejected|refused|cancell?ed)\s+${IT}`,
    String.raw`\bno\s+(?:funds|money)\s+(?:was|were|(?:has|have)\s+been)\s+(?:debited|credited|moved|taken|withdrawn|deducted)\b`,
    String.raw`\b(?:was|were|has|have)\s+not\s+(?:been\s+)?(?:debited|credited)\b`,
    // A line of its own, like a heading.
    String.raw`^${PAYMENT}\s+${BADLY}\W*$|^${BADLY}\s+${PAYMENT}${AS_TITLE}`,
  ].map((p) => new RegExp(p, "i")),
  SAYS_UNCLEAR = [
    String.raw`${THIS}${UP_TO}\b(?:is|was|were|remains?|(?:has|have)\s+been)\s+(?:(?:\w+ly|still|now)\s+)?${WAITING}\b`,
    String.raw`${WE}(?:have\s+|has\s+)?(?:reversed|suspended)\s+${IT}`,
    String.raw`^${PAYMENT}\s+${WAITING}\W*$|^${WAITING}\s+${PAYMENT}${AS_TITLE}`,
  ].map((p) => new RegExp(p, "i")),
  WILL_BE = /\bwill\s+(?:(?:now|soon|shortly)\s+)?be\s+(?:debited|credited)\b/i,
  CONDITION =
    /\b(?:if|when(?:ever)?|unless|where|in case|in the event)\b|\bshould\s+(?:you|this|the|your|an?|any|it)\b/i,
  /** Money that came back is a payment of its own. */ BACK = /\b(?:refund|revers)/i;

/** Alerts are short. Sentences are only looked for in the first part of a very long email. */
const LONGEST = 10_000;
/** What the sentences of an email say about its payment. */
function sentences(text: string, amount: string | null) {
  const failed: string[] = [],
    unclear: string[] = [],
    figures = amount?.replace(/[^\d.]/g, "") ?? "",
    // Many emails break their lines in the middle of a sentence.
    joined = text.slice(0, LONGEST).replace(/([a-z,])[ \t]*\n[ \t]*(?=[a-z])/g, "$1 ");
  for (const raw of joined.split(/(?<=[.!?])\s+|\n+/)) {
    const s = raw.trim().slice(0, 600);
    if (!s || s.endsWith("?")) continue;
    const first = (patterns: RegExp[]) => patterns.map((p) => p.exec(s)).find(Boolean),
      bad = first(SAYS_FAILED),
      m = bad ?? first(SAYS_UNCLEAR);
    if (!m) {
      if (figures && WILL_BE.test(s) && s.replace(/,/g, "").includes(figures)) unclear.push(s);
      continue;
    }
    const before = s.slice(0, m.index + m[0].length),
      after = s.slice(before.length);
    // "If this payment was declined, call us." and "A payment is declined if there is too little money."
    if (CONDITION.test(before.split(/[,;:]\s/).at(-1)!) || /^\s*,?\s*(?:if|unless|where)\b/i.test(after)) continue;
    if (/^\s*when\b/i.test(after) && /\bis\s+\S+$/i.test(before)) continue;
    (bad && !CONDITION.test(before) && !BACK.test(s) ? failed : unclear).push(s);
  }
  return { failed, unclear };
}

/** What the subject says. It often repeats what the payment was for, and that says nothing about how it ended. */
function subjectSays(subject: string, about: string | null, way: Direction | null) {
  const title = about ? subject.replace(about, " ") : subject,
    says = endingOf(title);
  if (BACK.test(subject)) return /\brevers/i.test(title) && way === "debit" ? "unclear" : null;
  return says === "failed" || (says === "unclear" && /\bpending\b|\bon hold\b|\bawaiting\b/i.test(title)) ? says : null;
}

const short = (s: string) => `“${s.length > 90 ? `${s.slice(0, 87).trimEnd()}…` : s}”`,
  SO = "so we cannot tell whether the money moved.";
export type Outcome =
  | { ended: "failed"; /** The bank's own reason, when it gives one. */ reason: string | null }
  | { ended: "unclear"; why: string }
  | null;

export function outcomeOf(m: {
  /** Everything that stands where a status does. */ statuses: string[];
  /** A line that says why. */ because: string | null;
  way: Direction | null;
  /** None for a row from a table, where words are only about what a payment was for. */
  email: { subject: string; about: string | null; /** Without what the payment was for. */ text: string } | null;
  amount: string | null;
}): Outcome {
  const said = m.statuses.map((s) => ({ s, end: endingOf(s) })),
    of = (end: Ending) => said.find((x) => x.end === end)?.s,
    [bad, open, good] = [of("failed"), of("unclear"), of("done")];
  if (bad && good) return { ended: "unclear", why: `It says both ${short(good)} and ${short(bad)}, ${SO}` };
  if (open ?? (said.length && !bad && !good))
    return { ended: "unclear", why: `Its status is ${short(open ?? said[0].s)}, ${SO}` };

  const told = m.email ? sentences(m.email.text, m.amount) : { failed: [], unclear: [] },
    title = m.email && subjectSays(m.email.subject, m.email.about, m.way),
    failed = [...told.failed, ...(title === "failed" ? [m.email!.subject] : [])],
    unclear = [...told.unclear, ...(title === "unclear" ? [m.email!.subject] : [])];
  if (bad) return { ended: "failed", reason: reasonIn([bad], m.because, told.failed) };
  const other = failed[0] ?? unclear[0];
  if (good && other) return { ended: "unclear", why: `It says ${short(good)}, but also ${short(other)}, ${SO}` };
  if (unclear.length) return { ended: "unclear", why: `It says ${short(unclear[0])}, ${SO}` };
  return failed.length ? { ended: "failed", reason: reasonIn([], m.because, failed) } : null;
}

/** Why a payment failed, in the bank's words: after its status, in a line of its own, or in the sentence itself. */
function reasonIn(statuses: string[], because: string | null, told: string[]) {
  const word = new RegExp(String.raw`^\W*${BADLY}\b(?:\s+${PAYMENT}\b)?\W*`, "i"),
    after = (s: string) =>
      /\b(?:due to|because of|because|owing to|as a result of)\s+(.+)/i.exec(s)?.[1] ??
      /\b(?:declined|failed|unsuccessful|rejected|cancell?ed)\s*[:(–—-]\s*(.+)/i.exec(s)?.[1];
  for (const s of [...statuses.map((x) => after(x) ?? x.replace(word, "")), because, ...told.map(after)]) {
    const why = s
      ?.split(/[.\n]/)[0]
      .replace(/^\W+|[\s,;:)]+$/g, "")
      .slice(0, 160);
    if (why && /[a-z]{3}/i.test(why) && !readTime(why)) return why[0].toUpperCase() + why.slice(1);
  }
  return null;
}
