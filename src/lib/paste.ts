import { LABELS } from "./banks/labels";
import { squash } from "./banks/lines";
import { linesOf } from "./banks/loose";
import { BadFile, openFile, type MailFile } from "./mail";

/** The most one notification may be. Real ones are a few hundred letters. */
export const LONGEST_PASTE = 100_000;
const HEADS =
  /^(?:from|sent|date|to|cc|subject|reply-to|message-id|mime-version|content-[a-z-]+|received|return-path)\s*:/i;

/** The lines above an email that say who sent it, when somebody copied those as well. */
function headsOf(text: string) {
  const lines = text.split("\n"),
    end = lines.findIndex((l) => !HEADS.test(l) && !/^\s+\S/.test(l)),
    heads = lines.slice(0, end < 0 ? undefined : end);
  return heads.some((l) => /^from\s*:.*\S+@\S+/i.test(l)) ? heads : null;
}

/**
 * Opens one notification that somebody pasted. With its From line it is an email like any other, and its sender is
 * checked. Without one, such as a text message, the person says which bank it is from, and that is kept with it.
 */
export async function openPasted(
  said: string,
  /** The bank they chose, and the account whose page they were on. */ from: { bank?: string; last4?: string } = {},
): Promise<MailFile> {
  const text = said
    .replace(/\r\n?/g, "\n")
    .replace(/^\s*(?:-+\s*(?:forwarded|original) message\s*-+|begin forwarded message:?)\s*\n+/i, "")
    .trim();
  if (text.length < 10) throw new BadFile("Paste the whole notification.");
  if (text.length > LONGEST_PASTE)
    throw new BadFile("That is too long for one notification. Load it as a file instead.");
  const heads = headsOf(text);
  if (heads) {
    const rest = text.split("\n").slice(heads.length).join("\n").trim(),
      kind = heads.some((l) => /^content-type\s*:/i.test(l)) ? [] : ["Content-Type: text/plain; charset=utf-8"],
      // Mail programs show "Sent", and leave spaces that a raw email does not have.
      lines = heads.map((l) => l.replace(/^sent(\s*):/i, "Date$1:").replace(/^([A-Za-z-]+)\s+:/, "$1:")),
      opened = await openFile(new TextEncoder().encode([...lines, ...kind, "", rest].join("\n")));
    if (!opened.emails.length) throw new BadFile(opened.broken[0]?.why ?? "That email could not be read.");
    return { ...opened, format: "pasted" };
  }
  if (!from.bank) throw new BadFile("Choose the bank it is from.");
  const accounts = LABELS.account.map(squash),
    names = linesOf(text).some((l) => accounts.includes(l.label) && /\d/.test(l.value)),
    body = [`Bank: ${from.bank}`, ...(names || !from.last4 ? [] : [`Account: ${from.last4}`]), "", text].join("\n");
  return {
    format: "pasted",
    broken: [],
    emails: [
      {
        position: 1,
        messageId: null,
        from: from.bank,
        to: null,
        subject: text.split("\n", 1)[0].slice(0, 100),
        sentAt: null,
        html: false,
        body,
        row: 0,
      },
    ],
  };
}
