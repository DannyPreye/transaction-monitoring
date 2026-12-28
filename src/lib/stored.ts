import { readAlert, type Parts } from "./banks/read";
import type { Bank } from "./banks/types";

/** What an email said, in a form the database can keep. */
export type StoredParts = Omit<Parts, "occurredAt"> & { occurredAt: string | null };
export const pack = (p: Parts): StoredParts => ({ ...p, occurredAt: p.occurredAt?.toISOString() ?? null });
export const unpack = (p: StoredParts): Parts => ({ ...p, occurredAt: p.occurredAt ? new Date(p.occurredAt) : null });

/** Reads a saved email again, for when the accounts or a person's decision have changed. */
export const readStored = (
  e: {
    sender: string;
    subject: string;
    html: boolean;
    body: string;
    sentAt: Date | null;
    row: number | null;
    unproven: boolean;
  },
  banks: Bank[],
) => readAlert({ ...e, from: e.sender }, banks);
