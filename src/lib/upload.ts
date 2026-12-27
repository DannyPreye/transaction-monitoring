import { unzipSync } from "fflate";
import { BadFile, decode, isExport, MAX_EMAILS, openFile, type MailFile } from "./mail";
import { readList, type Listed } from "./registry";
import { MAX_BYTES } from "./size";
import { isTable, openTable, type AccountHere } from "./table";

export type Chosen = { name: string; bytes: Uint8Array };
export type Opened = {
  mail: { name: string; size: number; file: MailFile }[];
  /** Accounts from a README or another small table that came along. */ listed: Listed[];
};

const MOST_FILES = 5_000,
  /** What a ZIP file may unpack to. A small one can hold gigabytes, so this is checked before anything is unpacked. */
  MOST_UNPACKED = 2 * MAX_BYTES;
const isZip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4;

/** The files in a ZIP that may matter here: mailboxes, single emails, tables and text. The rest is left alone. */
function unzip({ name, bytes }: Chosen): Chosen[] {
  let total = 0,
    files = 0,
    office = false;
  const fits = (path: string, size: number) => {
    const file = path.split("/").at(-1)!;
    office ||= path === "[Content_Types].xml";
    if (!file || file.startsWith(".") || path.startsWith("__MACOSX/")) return false;
    if (file.includes(".") && !/\.(?:mbox|eml|csv|txt|md)$/i.test(file)) return false;
    total += size;
    files++;
    if (total > MOST_UNPACKED || files > MOST_FILES)
      throw new BadFile(`${name} holds more than 16 MB or 5,000 files. Split it into smaller ones.`);
    return true;
  };
  let inside: Record<string, Uint8Array>;
  try {
    inside = unzipSync(bytes, { filter: (f) => fits(f.name, f.originalSize) });
  } catch (e) {
    if (e instanceof BadFile) throw e;
    throw new BadFile(`${name} is damaged or locked with a password, so it could not be opened.`);
  }
  if (office) throw new BadFile(`${name} is an Excel or Word file. Save the table as a .csv, and choose that.`);
  return Object.entries(inside).map(([path, b]) => ({ name: path.split("/").at(-1)!, bytes: b }));
}

/** Opens one file. What is inside decides what it is, not its name. */
async function openOne({ bytes }: Chosen, here?: AccountHere): Promise<{ file?: MailFile; listed?: Listed[] }> {
  if (bytes.length && bytes.length <= MAX_BYTES && !isZip(bytes)) {
    const text = decode(bytes);
    if (!isExport(text) && isTable(text)) {
      const { listed, ...file } = openTable(text, here);
      return { file, listed };
    }
  }
  try {
    return { file: await openFile(bytes) };
  } catch (e) {
    const listed = e instanceof BadFile ? readList(decode(bytes)) : [];
    if (listed.length) return { listed };
    throw e;
  }
}

/** Single emails that were chosen together are one import, not hundreds. */
function gather(mail: Opened["mail"], name?: string): Opened["mail"] {
  const single = mail.filter((m) => m.file.format === "eml");
  if (single.length < 2) return mail;
  if (single.length > MAX_EMAILS) throw new BadFile("Those are over 5,000 emails. Choose fewer at a time.");
  const file: MailFile = { format: "eml", emails: [], broken: [] };
  single.forEach((m, i) => {
    file.emails.push(...m.file.emails.map((e) => ({ ...e, position: i + 1 })));
    file.broken.push(...m.file.broken.map((b) => ({ ...b, position: i + 1 })));
  });
  return [
    ...mail.filter((m) => m.file.format !== "eml"),
    { name: name ?? `${single.length} emails`, size: single.reduce((a, m) => a + m.size, 0), file },
  ];
}

const KIND = ["mbox", "eml", "csv", "table"];
/**
 * Opens everything someone chose: mailboxes, tables of raw emails, single emails, tables of transactions, a list of
 * accounts, and ZIP files with any of those in them. Nothing is imported unless every chosen file can be opened.
 */
export async function openAll(
  chosen: Chosen[],
  /** The account they are for, when they were loaded from its company's page. */ here?: AccountHere,
): Promise<Opened> {
  const all: Opened = { mail: [], listed: [] };
  for (const c of chosen) {
    if (!isZip(c.bytes)) {
      try {
        const { file, listed } = await openOne(c, here);
        if (file) all.mail.push({ name: c.name, size: c.bytes.length, file });
        all.listed.push(...(listed ?? []));
      } catch (e) {
        throw e instanceof BadFile && chosen.length > 1
          ? new BadFile(`${c.name}: ${e.message} Nothing was imported.`)
          : e;
      }
      continue;
    }
    if (c.bytes.length > MAX_BYTES) throw new BadFile("That file is over 8 MB. Split it into smaller files.");
    const mail: Opened["mail"] = [];
    let listed = 0;
    for (const inner of unzip(c)) {
      try {
        const opened = await openOne(inner, here);
        if (opened.file) mail.push({ name: inner.name, size: inner.bytes.length, file: opened.file });
        all.listed.push(...(opened.listed ?? []));
        listed += opened.listed?.length ?? 0;
      } catch (e) {
        // A ZIP often has other papers in it. They matter only when there is nothing else.
        if (!(e instanceof BadFile)) throw e;
      }
    }
    if (!mail.length && !listed)
      throw new BadFile(`There are no transactions in ${c.name}. It should have an .mbox, .eml or .csv file in it.`);
    all.mail.push(...gather(mail, c.name));
  }
  all.mail = gather(all.mail).sort((a, b) => KIND.indexOf(a.file.format) - KIND.indexOf(b.file.format));
  return all;
}
