/**
 * There is a note with this name for as long as there may be mailboxes to read. The clock looks for it before it asks the
 * database, which then stays asleep, and costs nothing, while no mailbox is connected.
 */
export const NOTE = "mailboxes to read";

/**
 * What the app's own clock shows to be let in. It is made from the app's secret, so only the app can make it, and the
 * secret cannot be worked out from it.
 */
export async function clockKey(secret: string) {
  const bytes = (text: string) => new TextEncoder().encode(text),
    key = await crypto.subtle.importKey("raw", bytes(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]),
    made = await crypto.subtle.sign("HMAC", key, bytes("read the mailboxes that are due"));
  return [...new Uint8Array(made)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
