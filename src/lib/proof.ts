/**
 * Whether the server that took an email in could confirm who sent it. The From line is only text, so anyone can write
 * a bank's address there. The server checks it against what the bank has published (DMARC, DKIM and SPF), and notes the
 * outcome at the top of the email.
 */
export type Proof = "yes" | "no" | /** The server did not look, or did not say. */ "unsaid";

/** "alerts.bank.com" and "bank.com" are the same sender. In "bank.com.ng", the last two parts name nobody. */
export function family(domain: string) {
  const parts = domain.toLowerCase().replace(/\.$/, "").split("."),
    wide = parts.at(-1)?.length === 2 && /^(?:com?|org?|net|gov|edu|ac|mil|sch|plc|ltd)$/.test(parts.at(-2) ?? "");
  return parts.slice(wide ? -3 : -2).join(".");
}

type Check = { kind: string; result: string; about: string[] };
/** "mx.google.com; dkim=pass header.i=@bank.com; spf=pass (…) smtp.mailfrom=a@bank.com; dmarc=pass header.from=bank.com" */
function checksIn(line: string) {
  let plain = line.replace(/\s+/g, " ").slice(0, 10_000);
  // Remarks in brackets, which may have more brackets inside.
  for (let before = ""; before !== plain; ) [before, plain] = [plain, plain.replace(/\([^()]*\)/g, " ")];
  const parts = plain.split(";").map((p) => p.trim()),
    // Microsoft leaves out its own name, which should come first.
    by = parts[0]?.includes("=") ? "" : (parts.shift()?.split(" ")[0] ?? "");
  return {
    by: family(by),
    checks: parts.flatMap((p): Check[] => {
      const m = /^(dkim|spf|dmarc)\s*=\s*([a-z]+)/i.exec(p);
      if (!m) return [];
      const about = [...p.matchAll(/\b(?:header\.d|header\.i|smtp\.mailfrom|envelope-from)\s*=\s*"?([^\s";]+)/gi)];
      return [
        {
          kind: m[1].toLowerCase(),
          result: m[2].toLowerCase(),
          about: about.map((a) => family(a[1].split("@").at(-1)!)),
        },
      ];
    }),
  };
}

/** `results` are the email's Authentication-Results lines from the top down, and `domain` is the sender's. */
export function proofOf(results: string[], domain: string): Proof {
  const lines = results.map(checksIn).filter((l) => l.checks.length);
  if (!lines.length) return "unsaid";
  // The mailbox's own server writes at the top. A line further down may have come with the email, and proves nothing.
  // Only Apple spreads its checks over several lines, and the first one about each check is its own.
  const own = lines[0].by === "icloud.com" ? lines.filter((l) => l.by === "icloud.com") : lines.slice(0, 1),
    first = (kind: string) => own.flatMap((l) => l.checks).filter((c) => c.kind === kind),
    dmarc = first("dmarc")[0]?.result;
  if (dmarc === "fail") return "no";
  if (dmarc === "pass" || dmarc === "bestguesspass") return "yes";
  // A sender without a published rule: either check will do, as long as it is about the same sender. An email can have
  // several signatures, and all of them are on the line of the server that checked them.
  const dkim = own.find((l) => l.checks.some((c) => c.kind === "dkim"))?.checks.filter((c) => c.kind === "dkim") ?? [],
    others = [...dkim, ...first("spf").slice(0, 1)];
  return others.some((c) => c.result === "pass" && c.about.includes(family(domain))) ? "yes" : "no";
}
