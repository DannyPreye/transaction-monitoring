import type { Parts } from "./banks/read";

/** What an email said, in a form the database can keep. */
export type StoredParts = Omit<Parts, "occurredAt"> & { occurredAt: string | null };
export const pack = (p: Parts): StoredParts => ({ ...p, occurredAt: p.occurredAt?.toISOString() ?? null });
export const unpack = (p: StoredParts): Parts => ({ ...p, occurredAt: p.occurredAt ? new Date(p.occurredAt) : null });
