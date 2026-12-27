import { expect, it } from "vitest";
import { booksFor } from "@/server/books";
import { importFile } from "@/server/importing";
import { sampleMailbox } from "./made-up/emails";
import { bytes, file, hasDataset, MBOX, world } from "./world";

it("handles new, late, repeated, contradicting, unknown and false emails, each in its own way", async () => {
  const { db, lead } = await world(),
    { counts, total } = await importFile(db, lead, "made-up.mbox", bytes(sampleMailbox()));
  expect(total).toBe(12);
  expect(counts).toEqual({ posted: 4, repeat: 1, copy: 1, held: 4, failed: 1, notice: 1, unreadable: 0 });
  // A second time, every one of them is an exact copy.
  expect((await importFile(db, lead, "made-up.mbox", bytes(sampleMailbox()))).counts.repeat).toBe(12);
});

it.runIf(hasDataset)("carries on from the 200 emails without a gap", async () => {
  const { db, lead } = await world();
  await importFile(db, lead, "all.mbox", file(MBOX));
  await importFile(db, lead, "made-up.mbox", bytes(sampleMailbox()));
  const [alpha, horizon] = await booksFor(db, lead);
  expect(alpha.entries.at(-1)!.total).toBe(955_000_00);
  expect(horizon.entries.at(-1)!.total).toBe(10_080_000_00);
  for (const b of [alpha, horizon])
    expect(b.entries.filter((e) => e.reported !== null && e.reported !== e.estimate)).toEqual([]);
});
