import { describe, expect, it } from "vitest";
import { categoryOf } from "@/lib/category";

const of = (kind: "credit" | "debit", about: string | null, party: string | null = null) =>
  categoryOf({ kind, about, party }).name;

describe("categories", () => {
  it("covers every description in the 200 emails", () => {
    const want: [string, "credit" | "debit", string[]][] = [
      [
        "Goods and suppliers",
        "debit",
        [
          "Transfer to XYZ Suppliers",
          "Transfer to Trade supplier",
          "Transfer to Seed supplier",
          "Transfer to Bulk sesame purchase",
          "Transfer to Supplier deposit",
          "Inventory supplier",
          "Wholesale supplier",
          "Vendor settlement",
          "Vendor charges",
          "Inventory restock",
          "Bulk stock purchase",
          "Wholesale purchasing",
        ],
      ],
      [
        "Transport and delivery",
        "debit",
        [
          "Transfer to Haulage Partners",
          "Transfer to Haulage contract",
          "Transfer to Transport",
          "Transfer to Loading services",
          "Logistics Services Ltd",
          "Delivery contractor",
          "Freight services",
        ],
      ],
      [
        "Storage",
        "debit",
        [
          "Transfer to Warehouse charges",
          "Transfer to Warehouse rent",
          "Transfer to Warehouse settlement",
          "Depot services",
        ],
      ],
      ["Fuel", "debit", ["Transfer to Fuel supplier", "Transfer to Diesel purchase"]],
      ["Packaging", "debit", ["Transfer to Packaging"]],
      ["Running costs", "debit", ["Transfer to Utilities", "Utility payment", "Maintenance"]],
      [
        "Fees and charges",
        "debit",
        ["Transfer to Bank and operational fees", "Transfer to Inspection fees", "Bank charges"],
      ],
      ["Exports", "credit", ["Transfer from Export settlement", "Transfer from Export proceeds"]],
      [
        "Sales",
        "credit",
        [
          "Transfer from ABC Trading",
          "Transfer from Northern Grain Merchants",
          "Transfer from Eastern Produce Buyers",
          "Transfer from Local sales",
          "Transfer from Trade customer",
          "Global Trading Ltd",
          "Riverfront Distributors",
          "Trade proceeds",
          "Retail settlement",
          "Wholesale buyer",
        ],
      ],
    ];
    for (const [name, kind, list] of want)
      for (const about of list) expect([about, of(kind, about)]).toEqual([about, name]);
  });
  it("knows others a lender would expect, and says so when it does not know", () => {
    expect(of("debit", "Term loan repayment")).toBe("Loan repayments");
    expect(of("credit", "Loan disbursement")).toBe("Loans received");
    expect(of("credit", "Reversal of TXN045")).toBe("Refunds");
    expect(of("debit", "VAT December")).toBe("Tax and duty");
    expect(of("debit", "Staff salaries")).toBe("Running costs");
    expect(of("debit", "Transfer to Adaeze Okoro", "Adaeze Okoro")).toBe("Not categorised");
    expect(of("credit", null)).toBe("Not categorised");
    // Part of a longer word does not count.
    expect(of("debit", "Gastown Trustees")).toBe("Not categorised");
  });
});
