import { expect, it } from "vitest";
import { booksFor } from "@/server/books";
import { importFile, needsAccounts } from "@/server/importing";
import { makeWorkspace } from "@/server/workspaces";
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

it("asks whose accounts a file is about when that is news, and not when the same file comes again", async () => {
  const { db, lead } = await world(),
    load = async (v = lead) => (await importFile(db, v, "made-up.mbox", bytes(sampleMailbox()))).importId;
  // One of its emails is about an account nobody has set up. The others are recorded.
  expect(await needsAccounts(db, lead, [await load()])).toBe(true);
  expect(await needsAccounts(db, lead, [await load()])).toBe(false);
  // In a portfolio with no accounts nothing was recorded, so the question stays open.
  const empty = { ...lead, institutionId: await makeWorkspace(db, lead, { name: "Nothing in it" }) };
  expect(await needsAccounts(db, empty, [await load(empty)])).toBe(true);
  expect(await needsAccounts(db, empty, [await load(empty)])).toBe(true);
  expect(await needsAccounts(db, lead, [])).toBe(false);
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
