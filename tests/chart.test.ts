import { describe, expect, it } from "vitest";
import { blocks, each } from "@/lib/chart";
import type { Day } from "@/lib/ledger";
import { addDays } from "@/lib/time";

const days = (n: number) =>
  Array.from({ length: n }, (_, i): Day => ({
    day: addDays("2026-12-21", i),
    moneyIn: 100,
    moneyOut: 50,
    net: 50,
    count: 1,
    countIn: 1,
    countOut: 0,
    low: 0,
    close: 0,
  }));

describe("days on a chart", () => {
  it.each([
    // days, blocks on a screen and what each stands for, then the same on a phone
    [1, 1, "each day", 1, "each day"],
    [11, 11, "each day", 11, "each day"],
    [16, 16, "each day", 8, "every 2 days"],
    [45, 45, "each day", 7, "each week"],
    [46, 7, "each week", 7, "each week"],
    [365, 13, "every 30 days", 5, "every 91 days"],
  ])("puts %i days together so that each can be read and tapped", (n, wide, says, small, phone) => {
    const [a, b] = [blocks(days(n)), blocks(days(n), "phone")];
    expect([a.length, each(a), b.length, each(b)]).toEqual([wide, says, small, phone]);
    // Nothing is lost or counted twice.
    for (const list of [a, b])
      expect([
        list.reduce((x, y) => x + y.count, 0),
        list.reduce((x, y) => x + y.moneyIn, 0),
        list.at(-1)!.last,
      ]).toEqual([n, n * 100, addDays("2026-12-21", n - 1)]);
  });
});
