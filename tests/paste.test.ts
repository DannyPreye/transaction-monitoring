import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { BadFile } from "@/lib/mail";
import { LONGEST_PASTE, openPasted } from "@/lib/paste";
import type { Viewer } from "@/server/access";
import { booksFor } from "@/server/books";
import { importFile, importMail, linesIn } from "@/server/importing";
import { alertA, mailbox, world } from "./world";

let db: Db, lead: Viewer;
beforeEach(async () => ({ db, lead } = await world()));
const paste = async (said: string, from?: Parameters<typeof openPasted>[1]) => {
  const file = await openPasted(said, from),
    { importId } = await importMail(db, lead, { name: "Pasted notification", size: said.length, file });
  return (await linesIn(db, lead, importId))[0];
};
const entries = async (name = "Alpha") =>
  (await booksFor(db, lead)).find((b) => b.name.startsWith(name))!.entries.map((e) => [e.reference, e.total / 100]);

const BODY = alertA({
    ref: "TXN301",
    amount: "NGN 1,000,000.00",
    at: "02-Jan-2027 09:00",
    balance: "NGN 7,000,000.00",
  }),
  HEADS = [
    "From: Bank A Alerts <alerts@bank-a.example>",
    "Sent: Saturday, January 2, 2027 9:02 AM",
    "To: portfolio-alerts@bas-finance.example",
    "Subject: Debit alert",
  ].join("\n");
const SMS =
  "Acct: ******1234\nAmt: NGN250,000.00 DR\nDesc: POS purchase, fuel\nDate: 03-Jan-2027 14:10\nRef: S9001\nBal: NGN7,750,000.00";

describe("one pasted notification", () => {
  it("reads a whole email with its From line, as it is copied out of an inbox", async () => {
    const line = await paste(`${HEADS}\n\n${BODY}`);
    expect(line.result).toBe("posted");
    expect(await entries()).toEqual([["TXN301", 7_000_000]]);
    const [e] = await db.select().from(s.emails).where(eq(s.emails.id, line.emailId!));
    expect([e.sender, e.subject, e.row]).toEqual(["Bank A Alerts <alerts@bank-a.example>", "Debit alert", null]);
  });

  it("does not count it again when the same email comes in a file, or is pasted twice", async () => {
    await paste(`${HEADS}\n\n${BODY}`);
    expect((await paste(`${HEADS}\n\n${BODY}\n`)).result).toBe("repeat");
    expect((await importFile(db, lead, "a.mbox", mailbox({ body: BODY }))).counts).toMatchObject({
      posted: 0,
      copy: 1,
    });
    expect(await entries()).toHaveLength(1);
  });

  it("reads a text message, once somebody says which bank it is from", async () => {
    await expect(openPasted(SMS)).rejects.toThrow("Choose the bank it is from.");
    const line = await paste(SMS, { bank: "Bank A" });
    expect(line).toMatchObject({ result: "posted" });
    expect(await entries()).toEqual([["S9001", 7_750_000]]);
    const [e] = await db.select().from(s.emails).where(eq(s.emails.id, line.emailId!));
    expect(e.row).toBe(0);
    expect((await paste(SMS, { bank: "Bank A" })).result).toBe("repeat");
  });

  it("uses the account whose page it was pasted on when the message names none", async () => {
    const said = "Debit alert\nAmount: NGN 90,000.00\nDate: 03-Jan-2027 10:00\nDescription: Internet\nRef: S9002";
    expect(await paste(said, { bank: "Bank A" })).toMatchObject({ result: "held", reason: "details" });
    expect(await paste(said, { bank: "Bank A", last4: "1234" })).toMatchObject({ result: "posted" });
    // The message's own account always wins over the page it was pasted on.
    expect(await paste(SMS.replace("1234", "9999"), { bank: "Bank A", last4: "1234" })).toMatchObject({
      result: "held",
      reason: "account",
    });
  });

  it("holds an email from an address nobody has confirmed, whatever bank was chosen", async () => {
    const line = await paste(`${HEADS.replace("bank-a.example", "bank-a-alerts.example")}\n\n${BODY}`, {
      bank: "Bank A",
    });
    expect(line).toMatchObject({ result: "held", reason: "sender" });
    expect(await entries()).toEqual([]);
  });

  it("keeps a message with no payment in it out of the figures", async () => {
    expect((await paste("Our branches close early on Friday.", { bank: "Bank A" })).result).toBe("notice");
  });

  it("says what is wrong with what was pasted", async () => {
    await expect(openPasted("  ")).rejects.toThrow(BadFile);
    await expect(openPasted("x".repeat(LONGEST_PASTE + 1), { bank: "Bank A" })).rejects.toThrow("too long");
  });
});
