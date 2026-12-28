import { MAX_BYTES } from "./size";
import { parseBankTime } from "./time";
import Papa from "papaparse";
import PostalMime from "postal-mime";

/** One email, decoded. `body` is what was sent; `text` is what a person would read. */
export type Email = {
  messageId: string | null;
  from: string;
  to: string | null;
  subject: string;
  sentAt: Date | null;
  html: boolean;
  body: string;
  /** For a row from a table of transactions: its place in it, oldest first, or 0 when the table is in no order. */
  row?: number;
  /** The server of the mailbox it came from could not confirm who sent it. */ unproven?: boolean;
};
/** An entry in the file that could not be opened as an email at all. */
export type Broken = { position: number; why: string };
export type MailFile = {
  format: "mbox" | "csv" | "eml" | "table" | "pasted" | "mailbox";
  emails: (Email & { position: number })[];
  broken: Broken[];
};

export const MAX_EMAILS = 5_000;

/** Something wrong with the whole file. The message is written for the person who chose it. */
export class BadFile extends Error {}

const SEPARATOR = /^From \S+ .*\b\d{4}\b.*$/,
  HEADER = /^[A-Za-z][A-Za-z0-9-]*:/;

export function decode(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, "");
  } catch {
    return Buffer.from(bytes).toString("latin1");
  }
}

/** Cuts a mailbox into messages. Bytes are kept as they are, because each message names its own encoding. */
export function splitMbox(binary: string): string[] {
  const lines = binary.split("\n"),
    out: string[][] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\r$/, "");
    if (SEPARATOR.test(line) && HEADER.test(lines[i + 1] ?? "")) out.push([]);
    else out.at(-1)?.push(lines[i].replace(/^>(>*From )/, "$1"));
  }
  return out.map((l) => l.join("\n"));
}

const address = (a: { name?: string; address?: string } | undefined) =>
  a?.address ? (a.name ? `${a.name} <${a.address}>` : a.address) : "";

/** A real email has a handful of parts. Thousands of separators are an attempt to keep the app busy. */
const MOST_PARTS = 500;
async function openMessage(raw: string): Promise<Email> {
  if ((raw.match(/^--/gm)?.length ?? 0) > MOST_PARTS) throw new Error("Too many parts");
  const m = await PostalMime.parse(Buffer.from(raw, "latin1")),
    plain = m.text?.trim() ? m.text : "",
    // Some banks send a plain part that only says "open this in a browser". The figures are then in the HTML.
    html = m.html && (!plain || !/^[^:\n]{2,40}:.*\d/m.test(plain)) ? m.html : "";
  const sent = m.date ? new Date(m.date) : null;
  return {
    messageId: m.messageId?.trim() || null,
    from: address(m.from),
    to: m.to?.map(address).filter(Boolean).join(", ") || null,
    subject: m.subject?.trim() ?? "",
    sentAt: sent && !Number.isNaN(sent.getTime()) ? sent : null,
    html: !!html,
    body: (html || plain).replaceAll("\0", ""),
  };
}

/** Opens one email, or says why it is of no use. */
export async function openEmail(raw: string): Promise<Email | { why: string }> {
  try {
    const email = await openMessage(raw);
    if (!email.from) return { why: "This email does not say who sent it." };
    return email.body.trim() ? email : { why: "This email has no text." };
  } catch {
    return { why: "This email is damaged and could not be opened." };
  }
}
/** Only the top of an email: who sent it, when, what about, and what the server that took it in noted there. */
export async function openHead(raw: Uint8Array) {
  const m = await PostalMime.parse(raw),
    sent = m.date ? new Date(m.date) : null;
  return {
    from: address(m.from),
    subject: m.subject?.replace(/\s+/g, " ").trim() ?? "",
    sentAt: sent && !Number.isNaN(sent.getTime()) ? sent : null,
    results: m.headers.filter((h) => h.key === "authentication-results").map((h) => h.value),
  };
}

/** The columns an export may use for each part. */
const COLUMNS: Record<string, string[]> = {
  messageId: ["messageid", "id"],
  from: ["from", "sender", "fromaddress"],
  to: ["to", "recipient", "recipients"],
  sentAt: ["date", "sent", "sentat", "timestamp", "datetime", "received"],
  subject: ["subject", "title"],
  type: ["contenttype", "type", "format"],
  body: ["body", "message", "content", "text", "messagebody", "html"],
};
const squash = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
const columnsIn = (header: string[]) =>
  Object.fromEntries(
    Object.entries(COLUMNS).map(([part, names]) => [part, header.findIndex((h) => names.includes(squash(h)))]),
  );
const isHead = (header: string[]) => columnsIn(header).from >= 0 && columnsIn(header).body >= 0;
/** Whether this is a table of raw emails. */
export const isExport = (text: string) => isHead(Papa.parse<string[]>(text, { preview: 1 }).data[0] ?? []);

function openCsv(text: string): MailFile {
  const { data } = Papa.parse<string[]>(text, { skipEmptyLines: "greedy" }),
    at = columnsIn(data[0] ?? []),
    file: MailFile = { format: "csv", emails: [], broken: [] };
  data.slice(1).forEach((row, i) => {
    const cell = (part: string) => (at[part] >= 0 ? (row[at[part]] ?? "").trim() : ""),
      body = cell("body").replaceAll("\0", ""),
      // Numbers alone are day first, as everywhere else here.
      sent = cell("sentAt") ? (parseBankTime(cell("sentAt")) ?? new Date(cell("sentAt"))) : null;
    if (!cell("from") || !body)
      return void file.broken.push({
        position: i + 1,
        why: `This row has no ${!cell("from") ? "sender" : "message text"}.`,
      });
    file.emails.push({
      position: i + 1,
      messageId: cell("messageId") || null,
      from: cell("from"),
      to: cell("to") || null,
      subject: cell("subject"),
      sentAt: sent && !Number.isNaN(sent.getTime()) ? sent : null,
      html: /html/i.test(cell("type")) || /^\s*<(?:!doctype|html|body|div|table)\b/i.test(body),
      body,
    });
  });
  return file;
}

/** Opens a mailbox (.mbox), a table of raw emails (.csv) or one email (.eml). The contents decide which, not the name. */
export async function openFile(bytes: Uint8Array): Promise<MailFile> {
  if (!bytes.length) throw new BadFile("That file is empty.");
  if (bytes.length > MAX_BYTES) throw new BadFile("That file is over 8 MB. Split it into smaller files.");
  if (bytes.subarray(0, 4).join() === "80,75,3,4")
    throw new BadFile("That is a ZIP or Excel file. Take out the .mbox or .csv inside, and choose that.");
  const binary = Buffer.from(bytes).toString("latin1"),
    start = binary.replace(/^\u00ef\u00bb\u00bf/, "").trimStart(),
    file: MailFile = { format: "eml", emails: [], broken: [] };
  const lines = start.split("\n", 2);
  let messages: string[] | undefined;
  if (SEPARATOR.test(lines[0].replace(/\r$/, "")) && HEADER.test(lines[1] ?? "")) {
    messages = splitMbox(start);
    file.format = "mbox";
  } else {
    const text = decode(bytes);
    if (isExport(text)) {
      const csv = openCsv(text);
      if (!csv.emails.length && !csv.broken.length) throw new BadFile("That file has no emails in it.");
      if (csv.emails.length > MAX_EMAILS) throw new BadFile("That file has over 5,000 emails. Split it first.");
      return csv;
    }
    if (HEADER.test(start) && /^from:/im.test(start.split(/\r?\n\r?\n/, 1)[0])) messages = [start];
  }
  if (!messages)
    throw new BadFile(
      "That is not a file of transactions. Choose bank emails (.mbox, .eml, or a .csv with From and Body columns), or a table of transactions (.csv with a date, an amount, and whether it came in or went out).",
    );
  if (messages.length > MAX_EMAILS) throw new BadFile("That file has over 5,000 emails. Split it first.");
  for (const [i, raw] of messages.entries()) {
    const email = await openEmail(raw);
    if ("why" in email) file.broken.push({ position: i + 1, why: email.why });
    else file.emails.push({ ...email, position: i + 1 });
  }
  return file;
}

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
};
const HIDDEN = ["style", "script", "head", "title"],
  NEW_LINE = new Set(
    "br p div tr table tbody thead ul ol li h1 h2 h3 h4 h5 h6 blockquote section article hr body html".split(" "),
  );
/**
 * Turns HTML into the lines a person would see. Table cells stay on one line, so labels keep their values. It goes
 * through the text once and never looks for the same missing end twice, so no email can make it slow.
 */
export function htmlToText(html: string) {
  const out: string[] = [],
    missing = new Set<string>(),
    /** Where this next appears, or nowhere. */
    find = (what: RegExp, from: number) => {
      if (missing.has(what.source)) return null;
      what.lastIndex = from;
      const m = what.exec(html);
      if (!m) missing.add(what.source);
      return m && { start: m.index, end: m.index + m[0].length };
    };
  let at = 0;
  while (at < html.length) {
    const open = html.indexOf("<", at);
    out.push(html.slice(at, open < 0 ? undefined : open).replace(/[\r\n\t]+/g, " "));
    if (open < 0) break;
    const comment = html.startsWith("<!--", open) ? find(/-->/g, open + 4) : null,
      close = comment ?? find(/>/g, open + 2);
    if (!close) {
      out.push(html.slice(open).replace(/[\r\n\t]+/g, " "));
      break;
    }
    at = close.end;
    if (comment) continue;
    const [, slash, name = ""] = /^<(\/?)([a-z][a-z0-9]*)?/i.exec(html.slice(open, open + 20))!,
      tag = name.toLowerCase();
    if (!slash && HIDDEN.includes(tag)) at = find(new RegExp(`</${tag}\\s*>`, "gi"), at)?.end ?? at;
    else if (NEW_LINE.has(tag)) out.push("\n");
    else if (slash && (tag === "td" || tag === "th")) {
      const cell = /\s*<t[dh]\b/iy;
      cell.lastIndex = at;
      if (cell.test(html)) {
        out.push("\t");
        at = html.indexOf("<", at);
      }
    }
  }
  return out
    .join("")
    .replace(/&#x([0-9a-f]{1,6});/gi, (m, n) => point(parseInt(n, 16), m))
    .replace(/&#(\d{1,7});/g, (m, n) => point(Number(n), m))
    .replace(/&([a-z]{2,8});/gi, (m, n) => NAMED[n.toLowerCase()] ?? m)
    .replace(/[ \u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
const point = (n: number, otherwise: string) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : otherwise);

/** Characters that take no room on a page. Some emails have them in the middle of a word. */
const UNSEEN = /[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g;
export const readable = (e: Pick<Email, "html" | "body">) =>
  (e.html ? htmlToText(e.body) : e.body).replace(/\r\n?/g, "\n").replace(UNSEEN, "").trim();

/** alerts@bank.com, from "The Bank <alerts@bank.com>". */
export function addressOf(from: string) {
  const m = /<([^<>]+)>\s*$/.exec(from.trim());
  return (m ? m[1] : from).trim().toLowerCase();
}
export const domainOf = (from: string) => addressOf(from).split("@").at(-1) ?? "";
export const isFrom = (from: string, domain: string) =>
  addressOf(from).includes("@") && (domainOf(from) === domain || domainOf(from).endsWith(`.${domain}`));

const FORWARD = /^[> ]*(?:-{3,}\s*(?:forwarded message|original message)\s*-{3,}|begin forwarded message:)[ \t]*$/im;
export type Inside = { from: string; subject: string; sentAt: Date | null; text: string };
/** The message inside a forwarded email, or nothing. Goes through emails that were forwarded more than once. */
export function insideForward(text: string, depth = 0): Inside | null {
  const m = FORWARD.exec(text);
  if (!m || depth > 4) return null;
  let rest = text.slice(m.index + m[0].length).replace(/^\s*\n/, "");
  if (/^>/.test(rest)) rest = rest.replace(/^> ?/gm, "");
  const lines = rest.split("\n"),
    head: Record<string, string> = {};
  let i = 0;
  for (; i < lines.length; i++) {
    const h = /^\*?(From|Date|Sent|Subject|To|Cc|Reply-To)\*?:\*?\s*(.*)$/i.exec(lines[i].trim());
    if (h) head[h[1].toLowerCase()] = h[2].trim();
    else if (lines[i].trim() || Object.keys(head).length) break;
  }
  const inner = lines.slice(i).join("\n").trim(),
    deeper = insideForward(inner, depth + 1);
  if (deeper) return deeper;
  if (!head.from) return null;
  const sent = new Date((head.date ?? head.sent ?? "").replace(/\bat\b/i, ""));
  return {
    from: head.from,
    subject: head.subject ?? "",
    sentAt: Number.isNaN(sent.getTime()) ? null : sent,
    text: inner,
  };
}
