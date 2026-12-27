import type { Parts } from "./read";

/** A short code that is always the same for the same text. It only has to tell payments apart, not keep a secret. */
function code(text: string) {
  let a = 0xdeadbeef,
    b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36).toUpperCase().padStart(8, "0").slice(-8);
}

/**
 * A reference for a payment whose bank gives none, so that a copy of its email is still counted once. It rests on
 * what the email says: the account, the way the money went, the amount, the minute and the balance after it. Without
 * a balance, the description helps to tell two payments apart.
 */
export function standIn(p: Parts): string | null {
  if (!p.last4 || !p.kind || p.amount === null || !p.occurredAt) return null;
  const minute = Math.floor(p.occurredAt.getTime() / 60_000),
    last =
      p.balance ??
      `for ${(p.about ?? "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim()}`;
  return `NR-${code([p.last4, p.kind, p.amount, minute, last].join("|"))}`;
}
/** Whether a reference is one of these, and not one that a bank gave. */
export const isStandIn = (reference: string) => /^NR-[0-9A-Z]{8}$/.test(reference);
