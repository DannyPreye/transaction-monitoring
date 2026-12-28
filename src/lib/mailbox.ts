import { z } from "zod";
import type { Folder } from "./imap";
import { count } from "./money";
import { dayText } from "./time";

/** Where a mailbox may be, and how to get a password that only this app uses. */
export type Provider = {
  id: string;
  name: string;
  /** Its mail server. Empty when a person has to say. */ host: string;
  mine: RegExp | null;
  how: string;
  link?: { href: string; label: string };
};
export const PROVIDERS: Provider[] = [
  {
    id: "google",
    name: "Gmail or Google Workspace",
    host: "imap.gmail.com",
    mine: /^(?:gmail|googlemail)\.com$/,
    how: "Turn on 2-Step Verification in your Google Account. Then make an app password with any name, and paste its 16 letters here.",
    link: { href: "https://myaccount.google.com/apppasswords", label: "Open Google’s app passwords" },
  },
  {
    id: "yahoo",
    name: "Yahoo Mail",
    host: "imap.mail.yahoo.com",
    mine: /^(?:yahoo\.[a-z.]+|ymail\.com|rocketmail\.com)$/,
    how: "In your Yahoo account, open Security, generate an app password, and paste it here.",
  },
  {
    id: "icloud",
    name: "iCloud Mail",
    host: "imap.mail.me.com",
    mine: /^(?:icloud|me|mac)\.com$/,
    how: "At account.apple.com, open Sign-In and Security, make an app-specific password, and paste it here.",
  },
  {
    id: "other",
    name: "Another provider",
    host: "",
    mine: null,
    how: "If your provider has app passwords, make one for this. Otherwise it is the mailbox’s usual password.",
  },
];
export const providerFor = (address: string) =>
  PROVIDERS.find((p) => p.mine?.test(address.split("@").at(-1)!.trim().toLowerCase()));

const MICROSOFT = /(?:^|[.@])(?:(?:outlook|hotmail|live|msn)\.[a-z.]+|office365\.com|office\.com)$/i;
/** Microsoft has turned off signing in with any kind of password for this, so nobody should try for an hour. */
export const isMicrosoft = (addressOrHost: string) => MICROSOFT.test(addressOrHost.trim());
export const NO_MICROSOFT =
  "Outlook and Microsoft 365 no longer let an app sign in with a password. Have a rule there forward the bank’s emails to a mailbox somewhere else, and connect that one. Or load them here as a file.";

export const serverInput = z
  .string("Enter the name of the mail server.")
  .trim()
  .toLowerCase()
  .refine(
    (h) =>
      h.length <= 200 &&
      /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(h) &&
      !/\.(?:local|localhost|localdomain|internal|intranet|private|lan|home|corp|arpa)$/.test(h),
    "Enter the name of the mail server, such as mail.company.com.",
  );
/** What it takes to sign in to a mailbox. The page and the server check it with the same rules. */
export const signInInput = z
  .object({
    address: z
      .string("Enter the address of the mailbox.")
      .trim()
      .toLowerCase()
      .max(200, "Use 200 characters or fewer.")
      .pipe(z.email("Enter the address of the mailbox, such as alerts@company.com.")),
    password: z.string("Enter the app password.").min(1, "Enter the app password.").max(200, "That is too long."),
    provider: z.enum(PROVIDERS.map((p) => p.id) as [string, ...string[]], "Choose where the mailbox is."),
    server: z.string().optional(),
  })
  .transform((x, ctx) => {
    const { host } = PROVIDERS.find((p) => p.id === x.provider)!,
      typed = host ? null : serverInput.safeParse(x.server ?? "");
    if (typed && !typed.success) {
      ctx.addIssue({ code: "custom", path: ["server"], message: typed.error.issues[0].message });
      return z.NEVER;
    }
    if (isMicrosoft(x.address) || isMicrosoft(typed?.data ?? "")) {
      ctx.addIssue({ code: "custom", path: ["address"], message: NO_MICROSOFT });
      return z.NEVER;
    }
    return {
      address: x.address,
      host: host || typed!.data!,
      // Google shows its 16 letters in groups of four. The spaces are not part of it.
      password: /^(?:[a-z]{4}\s+){3}[a-z]{4}$/i.test(x.password.trim()) ? x.password.replace(/\s+/g, "") : x.password,
    };
  });

/** Someone who wrote to the mailbox. */
export type Writer = {
  address: string;
  name: string;
  emails: number;
  /** The latest subject and when that was, to tell who this is. */ subject: string;
  last: string | null;
  /** The bank it is known as here. */ bank: string | null;
  /** Most of it looks like a bank's alerts, or like alerts that somebody passes on. */ likely: boolean;
  /** The mailbox's own server could confirm none of these. */ doubt: boolean;
};
/** What a mailbox holds, before anything is read. */
export type Inside = {
  /** What was typed, encrypted. Only the server can open it, for this person and for half an hour. */ ticket: string;
  address: string;
  folder: string;
  folders: Folder[];
  since: string;
  /** Emails since that day, and how many of them were looked at. */ emails: number;
  looked: number;
  /** Whether the mail server says of any email that it checked who really sent it. */ checks: boolean;
  writers: Writer[];
};
/** What came of reading a mailbox: where to look at it, and words for when there is nothing to look at. */
export type MailNews = { to: string | null; say: string; /** How many emails were taken. */ emails: number };
export type MailStep = { say: string; n?: number; of?: number };

/** "Inbox, 3 senders, since 1 Dec 2026". */
export const whatItReads = (m: { folderName: string; senders: string[]; everyone: boolean; since: string }) =>
  `${m.folderName}, ${m.everyone ? "every sender" : count(m.senders.length, "sender")}, since ${dayText(m.since)}`;
