import { beforeAll, describe, expect, it } from "vitest";
import { readAlert } from "@/lib/banks/read";
import { openFile, type Email } from "@/lib/mail";
import { parseAmount, parseBalance } from "@/lib/money";
import { parseBankTime } from "@/lib/time";
import { traceOf, type Field } from "@/lib/trace";
import { file, hasDataset, MBOX } from "./world";

let emails: Email[];
beforeAll(async () => {
  if (hasDataset) emails = (await openFile(file(MBOX))).emails;
});
const marked = (e: Email) => {
  const { text, marks } = traceOf(e);
  return Object.fromEntries(marks.map((m) => [m.field, text.slice(m.start, m.end)])) as Partial<Record<Field, string>>;
};

describe("showing where each value came from", () => {
  it.runIf(hasDataset)("marks exactly what was read, in all 200 emails", () => {
    let alerts = 0;
    for (const e of emails) {
      const { parts, result } = readAlert(e),
        m = marked(e);
      if (result === "notice") continue;
      alerts++;
      if (parts.reference) expect(m.reference).toBe(parts.reference);
      if (parts.last4) expect(m.account).toContain(parts.last4);
      if (parts.amount) expect(parseAmount(m.amount!)).toEqual({ ok: true, kobo: parts.amount });
      if (parts.balance !== null) expect(parseBalance(m.balance!)).toEqual({ ok: true, kobo: parts.balance });
      if (parts.occurredAt) expect(parseBankTime(m.time!)?.getTime()).toBe(parts.occurredAt.getTime());
      if (parts.about) expect(m.about!.replace(/\s+/g, " ")).toBe(parts.about);
      if (parts.kind) expect(m.kind).toMatch(parts.kind === "credit" ? /credit|deposit/i : /debit|withdrawal/i);
    }
    expect(alerts).toBe(198);
  });
  it.runIf(hasDataset)("does not take a forwarded email's own date line for the bank's", () => {
    const e = emails.find((x) => /^fwd?:/i.test(x.subject))!,
      { text, marks } = traceOf(e),
      time = marks.find((m) => m.field === "time")!;
    expect(text.slice(0, time.start)).toMatch(/subject:/i);
  });
  it("marks nothing in an email from an unknown sender", () => {
    expect(
      traceOf({ from: "x@elsewhere.example", html: false, body: "Reference: TXN1\nAmount: NGN 5.00" }).marks,
    ).toEqual([]);
  });
});
