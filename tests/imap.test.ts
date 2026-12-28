import { describe, expect, it } from "vitest";
import { folderName, Mailbox, MailTrouble, spans, type Wire } from "@/lib/imap";

const bytes = (s: string) => new Uint8Array(Buffer.from(s, "utf8"));
/** A server that says these things, one for each time something is sent, in pieces of this many bytes. */
function scripted(says: string[], piece = Infinity) {
  const sent: string[] = [],
    left = [...says],
    have: Uint8Array[] = [];
  let shut = false;
  const say = (text?: string) => {
      const all = bytes(text ?? "");
      for (let i = 0; i < all.length; i += piece) have.push(all.slice(i, Math.min(all.length, i + piece)));
    },
    wire: Wire = {
      send(b) {
        const text = Buffer.from(b).toString("utf8");
        sent.push(text);
        say(left.shift());
      },
      next: async () => have.shift() ?? null,
      close: () => (shut = true),
    };
  say(left.shift());
  return { wire, sent, isShut: () => shut };
}
const HELLO = "* OK [CAPABILITY IMAP4rev1] Hi\r\n",
  IN = "w1 OK Welcome\r\n",
  open = async (says: string[], piece?: number) => {
    const s = scripted([HELLO, IN, ...says], piece);
    return { ...s, box: await Mailbox.open(s.wire, "me@x.example", "secret") };
  };
const why = (e: unknown) => (e instanceof MailTrouble ? e.why : e);

describe("signing in", () => {
  it("quotes what is plain, and announces the length of anything else", async () => {
    const plain = scripted([HELLO, IN]);
    await Mailbox.open(plain.wire, "me@x.example", 'a "b" \\c');
    expect(plain.sent).toEqual(['w1 LOGIN "me@x.example" "a \\"b\\" \\\\c"\r\n']);
    const other = scripted([HELLO, "+ go\r\n", "", IN]);
    // A line break in a password cannot start a command of its own.
    await Mailbox.open(other.wire, "me@x.example", "é\r\nw9 DELETE INBOX");
    expect(other.sent).toEqual(['w1 LOGIN "me@x.example" {19}\r\n', "é\r\nw9 DELETE INBOX", "\r\n"]);
  });
  it("asks what the server can do when it does not say", async () => {
    const s = scripted([
      "* OK Hi\r\n",
      "* CAPABILITY IMAP4rev1 LOGINDISABLED AUTH=PLAIN\r\nw1 OK\r\n",
      "+ \r\n",
      "w2 OK\r\n",
    ]);
    await Mailbox.open(s.wire, "me", "pass");
    expect(s.sent.slice(1)).toEqual(["w2 AUTHENTICATE PLAIN\r\n", `${btoa("\0me\0pass")}\r\n`]);
  });
  it.each([
    ["a wrong password", [HELLO, "w1 NO [AUTHENTICATIONFAILED] Invalid credentials (Failure)\r\n"], "refused"],
    ["a server that is full", [HELLO, "w1 NO [UNAVAILABLE] Try again later\r\n"], "busy"],
    ["a server that sends us away", ["* BYE Not now\r\n"], "busy"],
    ["something that is no mail server", ["HTTP/1.1 400 Bad Request\r\n"], "odd"],
    ["silence", [""], "lost"],
  ])("knows %s, and hangs up", async (_, says, is) => {
    const s = scripted(says);
    await expect(
      Mailbox.open(s.wire, "me", "pass").catch((e) => Promise.reject(new Error(String(why(e))))),
    ).rejects.toThrow(is);
    expect(s.isShut()).toBe(true);
  });
});

describe("reading what the server says", () => {
  const list =
      '* LIST (\\HasNoChildren) "/" INBOX\r\n* LIST (\\HasNoChildren) "/" "Bank \\"A\\""\r\n* LIST () NIL {7}\r\nEin (1)\r\n' +
      '* LIST (\\Noselect \\HasChildren) "/" "[Gmail]"\r\n* LIST (\\Trash) "/" "[Gmail]/Bin"\r\n* OK still here\r\nw2 OK done\r\n',
    mail = "From: a\r\n\r\n) w3 OK {5}\r\nnot the end\r\n",
    fetched =
      `* 1 FETCH (FLAGS (\\Seen) UID 7 BODY[]<0> {${mail.length}}\r\n${mail})\r\n* 4 EXISTS\r\n` +
      '* 2 FETCH (BODY[]<0> "Subject: x" UID 9)\r\n* 3 FETCH (FLAGS ())\r\nw3 OK done\r\n';
  // However the network cuts it up, it says the same.
  it.each([1, 2, 7, 64, Infinity])("in pieces of %s bytes", async (piece) => {
    const { box, sent } = await open([list, fetched], piece);
    expect((await box.folders()).map((f) => f.name)).toEqual(["Inbox", 'Bank "A"', "Ein (1)"]);
    const got = await box.emails([7, 9], 1000);
    expect([...got].map(([n, b]) => [n, Buffer.from(b).toString()])).toEqual([
      [7, mail],
      [9, "Subject: x"],
    ]);
    expect(sent.at(-1)).toBe("w3 UID FETCH 7,9 (UID BODY.PEEK[]<0.1000>)\r\n");
  });
  it("finds emails by day and number, and never the last one again", async () => {
    const { box, sent } = await open([
      "* 3 EXISTS\r\n* OK [UIDVALIDITY 42] x\r\nw2 OK [READ-ONLY] done\r\n",
      "* SEARCH 12\r\n* SEARCH 5 11\r\nw3 OK\r\n",
      "* SEARCH 12\r\nw4 OK\r\n",
      "* SEARCH\r\nw5 OK\r\n",
    ]);
    expect(await box.enter("INBOX")).toEqual({ validity: 42 });
    expect(await box.since("2026-12-01")).toEqual([5, 11, 12]);
    expect(await box.since("2026-12-01", 12)).toEqual([]);
    expect(await box.since("2026-12-01", 99)).toEqual([]);
    expect(sent.slice(1)).toEqual([
      'w2 EXAMINE "INBOX"\r\n',
      "w3 UID SEARCH SINCE 1-Dec-2026\r\n",
      "w4 UID SEARCH UID 13:* SINCE 1-Dec-2026\r\n",
      "w5 UID SEARCH UID 100:* SINCE 1-Dec-2026\r\n",
    ]);
  });
  it.each([
    ["a folder that is gone", ["w2 NO [NONEXISTENT] Unknown\r\n"], "folder"],
    ["a goodbye in the middle", ["* BYE Restarting\r\n"], "lost"],
    ["a line that makes no sense", ['* LIST ("\r\n'], "odd"],
    ["an email too big to be one", ["* 1 FETCH (BODY[] {99999999999}\r\n"], "odd"],
  ])("knows %s", async (_, says, is) => {
    const { box } = await open(says);
    expect(await box.enter("x").then(() => "fine", why)).toBe(is);
  });
  it("can hang up on a server that does not answer", async () => {
    const { box, isShut } = await open([""]);
    await box.leave();
    expect(isShut()).toBe(true);
  });
});

it("writes numbers and folder names the way they travel", () => {
  expect(spans([1, 2, 3, 7, 9, 10])).toBe("1:3,7,9:10");
  expect(folderName("Entw&APw-rfe")).toBe("Entwürfe");
  expect(folderName("&ZeVnLIqe-/A&-B")).toBe("日本語/A&B");
  expect(folderName(Buffer.from("Entwürfe", "utf8").toString("latin1"))).toBe("Entwürfe");
});
