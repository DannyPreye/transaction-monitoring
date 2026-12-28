import { createServer, type AddressInfo, type Socket } from "node:net";

export type Letter = {
  uid: number;
  /** The email itself, one character for each byte. */ raw: string;
  /** The day it came in, such as 2026-12-22. */ day: string;
};
type Folder = {
  validity: number;
  letters: Letter[];
  marks?: string;
  /** Its name in quotes, or as a counted block. */ counted?: boolean;
};
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const dayIn = (said: string) => {
  const [d, m, y] = said.split("-");
  return `${y}-${String(MONTHS.indexOf(m) + 1).padStart(2, "0")}-${d.padStart(2, "0")}`;
};

/**
 * A mail server for the tests: as much of IMAP as it takes to be read from. It writes down everything it is asked, so
 * a test can tell what was opened, and it refuses every command that would change something.
 */
export async function mailServer(o: { address: string; password: string; port?: number }) {
  const folders: Record<string, Folder> = { INBOX: { validity: 1, letters: [] } },
    asked: string[] = [],
    /** The numbers of the emails that were opened, not only looked at. */ opened: number[] = [],
    lines = new Set<Socket>(),
    server = createServer((line) => {
      lines.add(line);
      let have = "",
        inside: Folder | null = null,
        signedIn = false,
        rest: ((data: string) => void) | null = null;
      const say = (text: string) => void (line.writable && line.write(Buffer.from(`${text}\r\n`, "latin1")));
      line.on("close", () => lines.delete(line));
      line.on("error", () => {});
      const login = (tag: string, user: string, password: string) => {
        const wrong =
          here.refuse ??
          (user === o.address && password === here.password
            ? null
            : "[AUTHENTICATIONFAILED] Invalid credentials (Failure)");
        signedIn = !wrong;
        say(wrong ? `${tag} NO ${wrong}` : `${tag} OK [CAPABILITY IMAP4rev1] Welcome`);
      };
      /** One command, with quoted and counted text taken out of it. */
      const command = (words: string[]) => {
        const [tag, ...said] = words,
          what = said[0]?.toUpperCase() === "UID" ? `UID ${said[1].toUpperCase()}` : said[0]?.toUpperCase(),
          args = said.slice(what?.startsWith("UID") ? 2 : 1);
        asked.push([what, ...(what === "LOGIN" ? ["…"] : args)].join(" "));
        if (what === "CAPABILITY") {
          say(`* CAPABILITY IMAP4rev1 AUTH=PLAIN${here.noLogin ? " LOGINDISABLED" : ""}`);
          say(`${tag} OK done`);
        } else if (what === "LOGIN") login(tag, args[0], args[1]);
        else if (what === "AUTHENTICATE") {
          say("+ ");
          rest = (data) => {
            const [, user, password] = Buffer.from(data, "base64").toString("utf8").split("\0");
            login(tag, user, password);
          };
        } else if (what === "LOGOUT") {
          say("* BYE See you");
          say(`${tag} OK done`);
          line.end();
        } else if (!signedIn) say(`${tag} BAD Sign in first`);
        else if (what === "LIST") {
          for (const [name, f] of Object.entries(folders)) {
            const marks = `* LIST (${f.marks ?? "\\HasNoChildren"}) "/"`;
            say(f.counted ? `${marks} {${name.length}}\r\n${name}` : `${marks} "${name.replace(/["\\]/g, "\\$&")}"`);
          }
          say(`${tag} OK done`);
        } else if (what === "EXAMINE") {
          inside = folders[args[0]] ?? null;
          if (!inside) return say(`${tag} NO [NONEXISTENT] Unknown folder`);
          say("* FLAGS (\\Seen \\Deleted)");
          say(`* ${inside.letters.length} EXISTS`);
          say(`* OK [UIDVALIDITY ${inside.validity}] Fine`);
          say(`${tag} OK [READ-ONLY] done`);
        } else if (what === "UID SEARCH" && inside) {
          const from = args[0] === "UID" ? Number(args[1].split(":")[0]) : 0,
            day = dayIn(args[args.indexOf("SINCE") + 1]),
            last = inside.letters.at(-1)?.uid ?? 0,
            // "From 900 on" is never empty: the last one is always part of it.
            found = inside.letters.filter((l) => l.day >= day && l.uid >= Math.min(from, last));
          say(`* SEARCH${found.map((l) => ` ${l.uid}`).join("")}`);
          say(`${tag} OK done`);
        } else if (what === "UID FETCH" && inside) {
          if (here.hangUpAt && opened.length >= here.hangUpAt) return void line.destroy();
          const wanted = args[0].split(",").map((p) => p.split(":").map(Number)),
            items = args.slice(1).join(" "),
            fields = /HEADER\.FIELDS \(([^)]*)\)/i.exec(items)?.[1].toLowerCase().split(" "),
            most = Number(/<0\.(\d+)>/.exec(items)?.[1] ?? Infinity);
          for (const [i, l] of inside.letters.entries()) {
            if (!wanted.some(([a, b = a]) => l.uid >= a && l.uid <= b)) continue;
            const top = l.raw.slice(0, l.raw.search(/\r?\n\r?\n/)).replace(/\r?\n/g, "\r\n"),
              body = fields
                ? `${top
                    .split(/\r\n(?![ \t])/)
                    .filter((h) => fields.includes(h.split(":")[0].toLowerCase()))
                    .join("\r\n")}\r\n\r\n`
                : l.raw.slice(0, most);
            if (!fields) opened.push(l.uid);
            const name = fields ? `BODY[HEADER.FIELDS (${fields.join(" ").toUpperCase()})]` : "BODY[]<0>";
            say(`* ${i + 1} FETCH (UID ${l.uid} ${name} {${body.length}}\r\n${body})`);
          }
          // Things nobody asked for, as real servers send them.
          say(`* ${inside.letters.length} EXISTS`);
          say(`${tag} OK done`);
        } else say(`${tag} BAD Not here`);
      };
      let words: string[] | null = null,
        need = 0;
      const step = (): boolean => {
        if (need) {
          if (have.length < need) return false;
          words!.push(Buffer.from(have.slice(0, need), "latin1").toString("utf8"));
          have = have.slice(need);
          need = 0;
          return true;
        }
        const end = have.indexOf("\r\n");
        if (end < 0) return false;
        const text = have.slice(0, end);
        have = have.slice(end + 2);
        if (rest) {
          const go = rest;
          rest = null;
          go(text);
          return true;
        }
        const counted = /\{(\d+)\}$/.exec(text),
          part = counted ? text.slice(0, counted.index) : text,
          found = [...part.matchAll(/"((?:[^"\\]|\\.)*)"|([^\s"]+)/g)].map(
            (m) => m[1]?.replace(/\\(.)/g, "$1") ?? m[2],
          );
        words = [...(words ?? []), ...found];
        if (counted) {
          need = Number(counted[1]);
          say("+ Go on");
          return true;
        }
        const all = words;
        words = null;
        command(all);
        return true;
      };
      line.on("data", (d) => {
        have += d.toString("latin1");
        while (step());
      });
      say(here.greeting);
    });
  await new Promise<void>((done) => server.listen(o.port ?? 0, "127.0.0.1", done));
  const here = {
    port: (server.address() as AddressInfo).port,
    password: o.password,
    greeting: "* OK Ready",
    /** Turns away every sign-in with these words. */ refuse: null as string | null,
    noLogin: false,
    /** Hangs up once this many emails were opened. */ hangUpAt: 0,
    folders,
    asked,
    opened,
    /** Delivers emails, and gives back their numbers. */
    deliver(letters: string[], { folder = "INBOX", day = "2026-12-28" } = {}) {
      const f = (folders[folder] ??= { validity: 1, letters: [] });
      return letters.map((raw) => {
        const uid = (f.letters.at(-1)?.uid ?? 0) + 1;
        f.letters.push({ uid, raw, day });
        return uid;
      });
    },
    forget() {
      asked.length = opened.length = 0;
    },
    async close() {
      for (const l of lines) l.destroy();
      await new Promise((done) => server.close(done));
    },
  };
  return here;
}
export type MailServer = Awaited<ReturnType<typeof mailServer>>;

/** The single emails out of a mailbox file. */
export const letters = (mbox: Uint8Array) =>
  Buffer.from(mbox)
    .toString("latin1")
    .split(/^From [^\n]*\d{4}\r?\n/m)
    .filter((l) => l.trim());
/** The note that the mailbox's own server puts on top of an email it has checked. */
export const checked = (raw: string, result: "pass" | "fail", domain: string) =>
  `Authentication-Results: mx.company.example;\r\n dkim=${result} header.i=@${domain};\r\n spf=${result} smtp.mailfrom=alerts@${domain};\r\n dmarc=${result} (p=REJECT) header.from=${domain}\r\n${raw}`;
