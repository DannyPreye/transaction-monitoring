import { describe, expect, it } from "vitest";
import { splitMbox } from "@/lib/mail";
import { importFile } from "@/server/importing";
import { file, hasDataset, MBOX, snapshot, world } from "./world";

const LINE = "From MAILER-DAEMON Thu Dec 31 12:00:00 2026\n";
const pack = (list: string[]) => new Uint8Array(Buffer.from(list.map((m) => LINE + m).join("\n"), "latin1"));

describe.skipIf(!hasDataset)("order", () => {
  it("never matters: 20 random orders, whole and in two uploads, all give the same result", async () => {
    const messages = splitMbox(Buffer.from(file(MBOX)).toString("latin1"));
    expect(messages).toHaveLength(200);
    const first = await world();
    await importFile(first.db, first.lead, "in order", file(MBOX));
    const want = await snapshot(first.db, first.lead);
    let seed = 7;
    const random = () => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648;
    for (let round = 0; round < 20; round++) {
      const mixed = messages
          .map((m) => ({ m, r: random() }))
          .sort((a, b) => a.r - b.r)
          .map((x) => x.m),
        other = await world(),
        // In two uploads, the second may hold the original of something already posted from a copy.
        cut = round % 2 ? 40 + Math.floor(random() * 120) : 200;
      await importFile(other.db, other.lead, "part 1", pack(mixed.slice(0, cut)));
      if (cut < 200) await importFile(other.db, other.lead, "part 2", pack(mixed.slice(cut)));
      expect(await snapshot(other.db, other.lead), `round ${round}`).toEqual(want);
    }
  }, 240_000);
});
