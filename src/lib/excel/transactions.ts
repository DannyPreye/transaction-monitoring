import { aboutSheet } from "./about";
import { cashFlowSheet } from "./cash-flow";
import { C, masthead, S } from "./look";
import { choose, NAME, plan, type Given } from "./plan";
import { registerSheet } from "./register";
import { sharesSheet } from "./shares-sheet";
import { summarySheet } from "./summary";
import { Workbook } from "./write";

/** The transactions of the Transactions page as a workbook, narrowed down in the same way. */
export function transactionsBook(x: Given): { bytes: Uint8Array; name: string } {
  const chosen = choose(x),
    { name, subject, title, filters } = chosen,
    book = new Workbook(
      {
        title: subject,
        subject: "Transactions read from bank notifications",
        by: `${x.by}, ${x.institution}`,
        at: x.at,
      },
      { stripe: C.stripe },
    );
  if (chosen.list.length) {
    const p = plan(x, chosen);
    summarySheet(book, p);
    registerSheet(book, p);
    if (p.byDay) cashFlowSheet(book, p, false);
    if (p.byMonth) cashFlowSheet(book, p, true);
    sharesSheet(book, p, "category");
    sharesSheet(book, p, "who");
    aboutSheet(book, p);
  } else {
    const widths = [2.5, 90, 20, 2.5];
    book.sheet(NAME.all, { widths, tab: C.water, footer: subject }, (s) => {
      masthead(s, widths, NAME.all, title);
      s.skip(14);
      s.add([null, { value: "No transactions fit these filters.", style: S.heading }], 22);
      for (const said of filters) s.add([null, { value: said, style: S.note }], 16);
    });
  }
  return { bytes: book.finish(), name };
}
