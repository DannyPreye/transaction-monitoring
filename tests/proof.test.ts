import { describe, expect, it } from "vitest";
import { openHead } from "@/lib/mail";
import { family, proofOf } from "@/lib/proof";

const google = (rest: string) => `mx.google.com;\r\n       ${rest}`;
describe("whether a sender is confirmed", () => {
  it.each([
    [
      "Google, all well",
      [
        google(
          "dkim=pass header.i=@bank.com header.s=s1 header.b=abc;\r\n spf=pass (google.com: domain of a@bank.com designates 1.2.3.4 as permitted sender) smtp.mailfrom=a@bank.com;\r\n dmarc=pass (p=REJECT sp=REJECT dis=NONE) header.from=bank.com",
        ),
      ],
      "yes",
    ],
    [
      "Google, somebody else's server",
      [google("spf=softfail (google.com: x) smtp.mailfrom=a@bank.com; dmarc=fail (p=NONE) header.from=bank.com")],
      "no",
    ],
    [
      "signed by the bank, sent by a mailing service, no published rule",
      [
        google(
          "dkim=pass header.i=@alerts.bank.com; dkim=pass header.i=@service.com; spf=pass smtp.mailfrom=x@bounce.service.com",
        ),
      ],
      "yes",
    ],
    ["signed by somebody else only", [google("dkim=pass header.i=@evil.com; spf=pass smtp.mailfrom=x@evil.com")], "no"],
    ["a server that looks at nothing", ["mx.host.com; none"], "unsaid"],
    ["no note at all", [], "unsaid"],
    [
      "a note that came with the email",
      [google("spf=fail smtp.mailfrom=a@bank.com"), google("dmarc=pass header.from=bank.com")],
      "no",
    ],
    [
      "Microsoft, which leaves its name out",
      [
        "spf=pass (sender IP is 1.2.3.4) smtp.mailfrom=bank.com; dkim=pass (signature was verified) header.d=bank.com;dmarc=pass action=none header.from=bank.com;compauth=pass reason=100",
      ],
      "yes",
    ],
    [
      "Yahoo, without a space",
      [
        "atlas.mail.yahoo.com; dkim=pass header.i=@bank.com; spf=pass smtp.mailfrom=bank.com; dmarc=pass(p=REJECT) header.from=bank.com;",
      ],
      "yes",
    ],
    [
      "Apple, a line for each check",
      [
        "bimi.icloud.com; bimi=none",
        "dmarc.icloud.com; dmarc=none header.from=bank.com",
        "dkim-verifier.icloud.com; dkim=pass (2048-bit key) header.d=bank.com header.i=@bank.com",
        "spf.icloud.com; spf=none smtp.mailfrom=x@y.com",
      ],
      "yes",
    ],
    [
      "Apple, with a line that came with the email",
      [
        "dmarc.icloud.com; dmarc=fail header.from=bank.com",
        "spf.icloud.com; spf=fail smtp.mailfrom=bank.com",
        "dmarc.icloud.com; dmarc=pass header.from=bank.com",
      ],
      "no",
    ],
    [
      "a remark with the word in it",
      ["mx.host.com; spf=fail (dmarc=pass; dkim=pass header.d=bank.com) smtp.mailfrom=bank.com"],
      "no",
    ],
  ])("%s", (_, lines, is) => expect(proofOf(lines as string[], "bank.com")).toBe(is));

  it("knows which names belong together", () => {
    expect(["alerts.bank.com", "bank.com", "BANK.COM."].map(family)).toEqual(["bank.com", "bank.com", "bank.com"]);
    expect([family("alerts.bank.com.ng"), family("evil.com.ng"), family("mail.bank.ng")]).toEqual([
      "bank.com.ng",
      "evil.com.ng",
      "bank.ng",
    ]);
  });
  it("reads the notes at the top of an email in their order", async () => {
    const h = await openHead(
      Buffer.from(
        "Authentication-Results: a.com;\r\n spf=pass\r\nAuthentication-Results: b.com; none\r\nFrom: =?utf-8?B?w4k=?= <X@Bank.com>\r\nSubject: Hi\r\n there\r\nDate: Mon, 28 Dec 2026 08:00:00 +0100\r\n\r\n",
      ),
    );
    expect(h).toMatchObject({ from: "É <X@Bank.com>", subject: "Hi there", sentAt: new Date("2026-12-28T07:00:00Z") });
    expect(h.results.map((r) => r.split(";")[0])).toEqual(["a.com", "b.com"]);
  });
});
