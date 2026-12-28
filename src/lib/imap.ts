/**
 * The little of IMAP that reading a mailbox takes: sign in, list the folders, open one, and fetch emails. Folders are
 * opened with EXAMINE and emails are fetched with PEEK, so nothing in a mailbox ever changes and unread emails stay
 * unread. There is no command in here that could write, move or delete anything.
 */

/** A connection: bytes out, and bytes in. */
export type Wire = {
  send(bytes: Uint8Array): void;
  /** What came in next, or nothing once the other side has hung up. */ next(): Promise<Uint8Array | null>;
  close(): void;
};

export type Why = "unreachable" | "refused" | "busy" | "folder" | "lost" | "odd" | "sealed";
/** Something went wrong with a mailbox. */
export class MailTrouble extends Error {
  constructor(
    readonly why: Why,
    /** The server's own explanation, if it gave one. */ readonly said = "",
  ) {
    super(said ? `${why}: ${said}` : why);
  }
}
/** The server said no to one command. What that means depends on the command. */
class No extends Error {}

type Value = string | null | Uint8Array | Value[];
type Part = string | Uint8Array;
/** Something to send that is not a command word: text in UTF-8, or a folder's name just as the server gave it. */
type Said = { text: string } | { raw: string };

/** Longer than any list of numbers a server sends, and short enough to hold. */
const LONGEST_LINE = 8 * 1024 * 1024,
  LARGEST_BLOCK = 40 * 1024 * 1024,
  /** A reply that is only words for a person, which may hold any characters. */ STATUS =
    /^(\*|\S+) (OK|NO|BAD|BYE|PREAUTH)\b ?([^]*)$/i,
  PLAIN = /^[\x20-\x7e]*$/,
  BUSY = /\[(?:unavailable|inuse|limit|serverbug)\]|too many|try again|temporar|rate limit/i;
const latin1 = (b: Uint8Array) => Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString("latin1"),
  asLatin1 = (s: string) => new Uint8Array(Buffer.from(s, "latin1"));

/** Takes one reply apart into words, "quoted text", counted blocks and (lists). */
function takeApart(parts: Part[]): Value[] {
  const status = STATUS.exec(String(parts[0]));
  if (status) return status.slice(1);
  const all: Value[] = [],
    open = [all];
  for (const part of parts) {
    if (typeof part !== "string") {
      open.at(-1)!.push(part);
      continue;
    }
    // Square brackets belong to the word they are in, whatever is between them: BODY[HEADER.FIELDS (FROM)].
    const word = /\s*(?:(\()|(\))|"((?:[^"\\]|\\.)*)"|((?:\[[^\]]*\]|[^\s()"[])+)|$)/y;
    while (word.lastIndex < part.length) {
      const m = word.exec(part);
      if (!m) throw new MailTrouble("odd", part.slice(0, 200));
      if (m[1]) {
        const list: Value[] = [];
        open.at(-1)!.push(list);
        open.push(list);
      } else if (m[2]) {
        if (open.length < 2) throw new MailTrouble("odd", part.slice(0, 200));
        open.pop();
      } else if (m[3] !== undefined) open.at(-1)!.push(m[3].replace(/\\(.)/g, "$1"));
      else if (m[4]) open.at(-1)!.push(/^nil$/i.test(m[4]) ? null : m[4]);
    }
  }
  return all;
}

/** Folder names travel in an old code for seven bits: "Entw&APw-rfe" is "Entwürfe". */
export function folderName(raw: string) {
  if (!PLAIN.test(raw)) return Buffer.from(raw, "latin1").toString("utf8");
  return raw.replace(/&([^-]*)-/g, (_, code: string) => {
    if (!code) return "&";
    const bytes = Buffer.from(code.replaceAll(",", "/"), "base64");
    return bytes
      .subarray(0, bytes.length & ~1)
      .swap16()
      .toString("utf16le");
  });
}
/** 1,2,3,7 as "1:3,7". Only numbers that were asked for are ever in it. */
export function spans(numbers: number[]) {
  const out: [number, number][] = [];
  for (const n of numbers) {
    const last = out.at(-1);
    if (last && n === last[1] + 1) last[1] = n;
    else out.push([n, n]);
  }
  return out.map(([a, b]) => (a === b ? a : `${a}:${b}`)).join(",");
}
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
/** "2026-12-01" the way a mail server wants it. */
const mailDay = (day: string) => `${Number(day.slice(8))}-${MONTHS[Number(day.slice(5, 7)) - 1]}-${day.slice(0, 4)}`;

/** Where bank notifications never are, and where nobody should be reading by accident. */
const NOT_HERE = /^\\(?:noselect|nonexistent|drafts|sent|trash|junk)$/i;
export type Folder = { /** As the server knows it. */ id: string; name: string };

export class Mailbox {
  private have: Uint8Array = new Uint8Array(0);
  private count = 0;
  private constructor(private wire: Wire) {}

  /** Signs in. The connection is closed again when that does not work. */
  static async open(wire: Wire, user: string, password: string) {
    const box = new Mailbox(wire);
    try {
      const hello = STATUS.exec(String((await box.reply())[0]));
      if (hello?.[2].toUpperCase() === "BYE") throw new MailTrouble("busy", hello[3]);
      if (hello?.[1] !== "*" || hello[2].toUpperCase() !== "OK") throw new MailTrouble("odd", hello?.[0]);
      const can = /\[CAPABILITY ([^\]]*)\]/i.exec(hello[3])?.[1] ?? (await box.run("CAPABILITY")).flat().join(" ");
      try {
        if (/\blogindisabled\b/i.test(can)) await box.proveSelf(user, password);
        else await box.run("LOGIN", { text: user }, { text: password });
      } catch (e) {
        if (!(e instanceof No)) throw e;
        throw new MailTrouble(BUSY.test(e.message) ? "busy" : "refused", e.message);
      }
      return box;
    } catch (e) {
      wire.close();
      throw e;
    }
  }
  /** The other way to sign in, for servers that have turned LOGIN off. */
  private async proveSelf(user: string, password: string) {
    const tag = this.tag();
    this.wire.send(asLatin1(`${tag} AUTHENTICATE PLAIN\r\n`));
    await this.answer(tag, true);
    this.wire.send(asLatin1(`${Buffer.from(`\0${user}\0${password}`, "utf8").toString("base64")}\r\n`));
    await this.answer(tag);
  }

  private tag = () => `w${++this.count}`;
  private async more() {
    const next = await this.wire.next();
    if (!next) throw new MailTrouble("lost");
    if (!this.have.length) this.have = next;
    else {
      const both = new Uint8Array(this.have.length + next.length);
      both.set(this.have);
      both.set(next, this.have.length);
      this.have = both;
    }
  }
  private async line() {
    let from = 0;
    for (;;) {
      const end = this.have.indexOf(10, from);
      if (end >= 0) {
        const text = latin1(this.have.subarray(0, end)).replace(/\r$/, "");
        this.have = this.have.subarray(end + 1);
        return text;
      }
      if (this.have.length > LONGEST_LINE) throw new MailTrouble("odd", "a line without an end");
      from = this.have.length;
      await this.more();
    }
  }
  private async block(size: number) {
    if (size > LARGEST_BLOCK) throw new MailTrouble("odd", `a block of ${size} bytes`);
    const out = new Uint8Array(size);
    let at = 0;
    while (at < size) {
      if (!this.have.length) await this.more();
      const some = this.have.subarray(0, size - at);
      out.set(some, at);
      at += some.length;
      this.have = this.have.subarray(some.length);
    }
    return out;
  }
  /** One whole reply. Long text comes as a counted block in the middle of a line, and stays apart from it. */
  private async reply(): Promise<Part[]> {
    const parts: Part[] = [];
    for (;;) {
      const line = await this.line(),
        counted = !parts.length && STATUS.test(line) ? null : /\{(\d+)\+?\}$/.exec(line);
      if (!counted) {
        parts.push(line);
        return parts;
      }
      parts.push(line.slice(0, counted.index), await this.block(Number(counted[1])));
    }
  }
  /** Reads up to the reply that ends a command, or up to where the server asks for the rest of it. */
  private async answer(tag: string, goAhead = false) {
    const replies: Value[][] = [];
    for (;;) {
      const parts = await this.reply(),
        first = String(parts[0]),
        status = STATUS.exec(first);
      if (first.startsWith("+")) {
        if (goAhead) return replies;
      } else if (status?.[1] === tag) {
        if (status[2].toUpperCase() !== "OK") throw new No(status[3]);
        return replies;
      } else if (status?.[2].toUpperCase() === "BYE") throw new MailTrouble("lost", status[3]);
      else if (first.startsWith("* ")) replies.push(takeApart(parts));
    }
  }
  private async run(...words: (string | Said)[]) {
    const tag = this.tag();
    let line = tag;
    for (const w of words) {
      if (typeof w === "string") {
        line += ` ${w}`;
        continue;
      }
      const said = "raw" in w ? w.raw : w.text;
      if (PLAIN.test(said)) {
        line += ` "${said.replace(/["\\]/g, "\\$&")}"`;
        continue;
      }
      // Anything else is announced by its length, so no character in it can be taken for a command.
      const bytes = "raw" in w ? asLatin1(said) : new TextEncoder().encode(said);
      this.wire.send(asLatin1(`${line} {${bytes.length}}\r\n`));
      await this.answer(tag, true);
      this.wire.send(bytes);
      line = "";
    }
    this.wire.send(asLatin1(`${line}\r\n`));
    return this.answer(tag);
  }

  /** The folders that may hold bank emails, the inbox first. */
  async folders(): Promise<Folder[]> {
    const list = (await this.run("LIST", { text: "" }, { text: "*" })).flatMap((r) => {
      const [, what, marks, , name] = r;
      if (String(what).toUpperCase() !== "LIST" || !Array.isArray(marks) || name == null || Array.isArray(name))
        return [];
      const id = typeof name === "string" ? name : latin1(name);
      return marks.some((m) => NOT_HERE.test(String(m))) ? [] : [{ id, name: folderName(id) }];
    });
    const inbox = (f: Folder) => f.id.toUpperCase() === "INBOX";
    return [
      { id: list.find(inbox)?.id ?? "INBOX", name: "Inbox" },
      ...list.filter((f) => !inbox(f)).sort((a, b) => a.name.localeCompare(b.name)),
    ];
  }
  /** Opens a folder to read. The numbers of its emails mean the same for as long as `validity` stays the same. */
  async enter(folder: string) {
    try {
      const said = (await this.run("EXAMINE", { raw: folder })).map((r) => r.map(String).join(" ")).join("\n");
      return { validity: Number(/\[UIDVALIDITY (\d+)\]/i.exec(said)?.[1] ?? 0) };
    } catch (e) {
      throw e instanceof No ? new MailTrouble(BUSY.test(e.message) ? "busy" : "folder", e.message) : e;
    }
  }
  /** The numbers of the emails that came in from this day on, and after this number. The oldest first. */
  async since(day: string, after = 0) {
    const replies = await this.sure(
        this.run("UID SEARCH", ...(after ? [`UID ${after + 1}:*`] : []), `SINCE ${mailDay(day)}`),
      ),
      // Asked for "from here on", a server gives its last email even when that one is older.
      found = replies.filter((r) => String(r[1]).toUpperCase() === "SEARCH").flatMap((r) => r.slice(2).map(Number));
    return [...new Set(found.filter((n) => Number.isSafeInteger(n) && n > after))].sort((a, b) => a - b);
  }
  private async fetch(numbers: number[], what: string) {
    const out = new Map<number, Uint8Array>();
    if (!numbers.length) return out;
    for (const [, , word, list] of await this.sure(this.run("UID FETCH", spans(numbers), `(UID ${what})`))) {
      if (String(word).toUpperCase() !== "FETCH" || !Array.isArray(list)) continue;
      let number = 0,
        body: Uint8Array | null = null;
      for (let i = 0; i + 1 < list.length; i += 2) {
        const name = String(list[i]).toUpperCase(),
          value = list[i + 1];
        if (name === "UID") number = Number(value);
        else if (name.startsWith("BODY["))
          body = value instanceof Uint8Array ? value : asLatin1(typeof value === "string" ? value : "");
      }
      if (number && body) out.set(number, body);
    }
    return out;
  }
  private sure = <T>(work: Promise<T>) =>
    work.catch((e) => {
      throw e instanceof No ? new MailTrouble(BUSY.test(e.message) ? "busy" : "odd", e.message) : e;
    });
  /** Only the lines that say who sent it, when, and what about. Nothing of the message itself. */
  heads = (numbers: number[]) =>
    this.fetch(numbers, "BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE AUTHENTICATION-RESULTS)]");
  /** Whole emails, each up to this many bytes. A notification is short, and what is after that is an attachment. */
  emails = (numbers: number[], most: number) => this.fetch(numbers, `BODY.PEEK[]<0.${most}>`);

  /** Says goodbye and hangs up. */
  async leave() {
    await Promise.race([this.run("LOGOUT").catch(() => {}), new Promise((done) => setTimeout(done, 1500))]);
    this.wire.close();
  }
}
