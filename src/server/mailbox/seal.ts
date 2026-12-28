/**
 * Keeps the password of a mailbox unreadable, in the database and in a browser. The key is made from the app's own
 * secret, which is never in the database. What the text is about is part of the lock, so it opens nowhere else: a saved
 * password cannot be moved to another mailbox or another server.
 */
const bytes = (text: string) => new TextEncoder().encode(text);

async function key() {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET is not set");
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: bytes("mailbox passwords") },
    await crypto.subtle.importKey("raw", bytes(secret), "HKDF", false, ["deriveKey"]),
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function seal(text: string, about: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12)),
    shut = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: bytes(about) }, await key(), bytes(text));
  return Buffer.concat([iv, new Uint8Array(shut)]).toString("base64url");
}
/** Nothing, when it was sealed for something else, with another key, or has been touched. */
export async function unseal(sealed: string, about: string) {
  const all = new Uint8Array(Buffer.from(sealed, "base64url"));
  if (all.length < 28) return null;
  try {
    const open = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: all.subarray(0, 12), additionalData: bytes(about) },
      await key(),
      all.subarray(12),
    );
    return new TextDecoder().decode(open);
  } catch {
    return null;
  }
}
