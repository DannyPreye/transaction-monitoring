import { expect, it } from "vitest";
import { pieces } from "@/lib/pieces";

const names = ["TXN026", "TXN027", "TXNFAILED", "TXN026·1234"];
it("turns every reference into a link, and drops the brackets around them", () => {
  expect(pieces("Cash fell to ₦395,000 [TXN026, TXN027].", names)).toEqual([
    "Cash fell to ₦395,000 ",
    { ref: "TXN026" },
    " ",
    { ref: "TXN027" },
    ".",
  ]);
  expect(pieces("TXNFAILED came later.", names)).toEqual([{ ref: "TXNFAILED" }, " came later."]);
  expect(pieces("See TXN026·1234 (TXN027 and TXN026)", names)).toEqual([
    "See ",
    { ref: "TXN026·1234" },
    " ",
    { ref: "TXN027" },
    " ",
    { ref: "TXN026" },
  ]);
});
it("leaves everything else as it was", () => {
  expect(pieces("[note] TXN0261 is not TXN999", names)).toEqual(["[note] TXN0261 is not TXN999"]);
  expect(pieces("Nothing to link", [])).toEqual(["Nothing to link"]);
});
