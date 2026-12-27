import { describe, expect, it } from "vitest";
import { csvLine } from "@/lib/csv";
import { addressFor } from "@/lib/address";
import { filtersOf, matches } from "@/lib/filters";

describe("filters", () => {
  it("reads an address, and ignores what makes no sense", () => {
    expect(filtersOf({ type: "sideways", from: "2026-02-31", to: "soon", page: "-4", q: "  fuel " })).toEqual({
      company: null,
      account: null,
      type: null,
      category: null,
      from: null,
      to: null,
      q: "fuel",
      page: 1,
    });
  });
  it("swaps dates that are the wrong way round", () => {
    const f = filtersOf({ from: "2026-12-30", to: "2026-12-24" });
    expect([f.from, f.to]).toEqual(["2026-12-24", "2026-12-30"]);
  });
  it("writes the same address it reads", () => {
    const f = filtersOf({
      company: "c1",
      type: "debit",
      category: "goods",
      from: "2026-12-24",
      q: "XYZ & co",
      page: "3",
    });
    expect(filtersOf(Object.fromEntries(new URL(addressFor(f), "http://x").searchParams))).toEqual(f);
  });
  it("finds by reference, name, description or exact amount", () => {
    const e = { reference: "TXN026", party: null, about: "Transfer to XYZ Suppliers", amount: 340_000_000 };
    for (const q of ["txn026", "xyz", "3,400,000", "NGN 3,400,000.00", "transfer to"]) expect(matches(e, q)).toBe(true);
    for (const q of ["3,400", "horizon"]) expect(matches(e, q)).toBe(false);
  });
});

describe("CSV export", () => {
  it("quotes what needs it, and never lets an email's words run as a formula", () => {
    expect(csvLine(["a,b", 'say "hi"', null, -12.5])).toBe('"a,b","say ""hi""",,-12.5\r\n');
    expect(csvLine(['=HYPERLINK("http://x")'])).toBe(`"'=HYPERLINK(""http://x"")"\r\n`);
    expect(csvLine(["+1", "-1", "@x"])).toBe("'+1,'-1,'@x\r\n");
  });
});
