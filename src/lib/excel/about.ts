import { count, naira } from "../money";
import { moment } from "../time";
import { accountName } from "./columns";
import { C, hair, lines, masthead, S } from "./look";
import { NAME, type Plan } from "./plan";
import type { Workbook } from "./write";

/** What is in the file, what each column means, and how the figures are worked out. */
export function aboutSheet(book: Workbook, p: Plan) {
  const { x, scope, t, title, when, filters, whole, byDay, byMonth, failed } = p;
  const widths = [2.5, 32, 106, 2.5],
    parts: [string, [string, string][]][] = [
      [
        "What is in it",
        [
          [
            "Covers",
            scope.length === 1
              ? title
              : `${count(scope.length, "company", "companies")}: ${scope.map((b) => b.name).join(", ")}`,
          ],
          [
            "Accounts",
            scope
              .flatMap((b) => b.accounts.map((a) => `${accountName(a)}${scope.length > 1 ? ` (${b.name})` : ""}`))
              .join(", "),
          ],
          ["Transactions", `${count(t.count, "transaction")}, ${when}`],
          [
            "Filters",
            filters.length ? `${filters.join(". ")}.` : "None. Every transaction of these companies is here.",
          ],
          ["Prepared", `${moment(x.at)}, by ${x.by}, ${x.institution}`],
          ["Currency", "Nigerian naira (NGN), exact to the kobo."],
          ["Times", "West Africa Time, one hour ahead of UTC. The time is empty where the bank gave only a day."],
        ],
      ],
      [
        "The sheets",
        [
          [NAME.summary, "The key figures, two charts, the largest names, and what stands out."],
          [
            NAME.all,
            "One row for each payment. Use the buttons in the headings to sort and filter. The totals above them follow what is shown.",
          ],
          ...(byDay ? [[NAME.days, "Cash flow for each day, quiet days included."] as [string, string]] : []),
          ...(byMonth ? [[NAME.months, "The same for each month."] as [string, string]] : []),
          [NAME.categories, "What money was spent on and where it came from."],
          [NAME.partners, "Who was paid and who paid, the largest first."],
        ],
      ],
      [
        "What the columns mean",
        [
          [
            "Reference",
            "The bank’s own reference. It opens the transaction in the app, with the original email. You need to be signed in.",
          ],
          [
            "Counterparty or purpose",
            "The other side of the payment. Where the bank gave no name, what the payment was for.",
          ],
          [
            "Category",
            "Told from the words in the bank’s email by fixed lists, so the same words always get the same category.",
          ],
          [
            "Estimated balance",
            `What the app works out: the opening balance, plus credits, less debits, in the order they happened.${
              scope.some((b) => b.accounts.length > 1)
                ? " It is given for the account, and for all accounts of the company together."
                : ""
            } In red when the company is below its minimum.`,
          ],
          [
            "Bank-reported balance",
            "The balance the bank printed in the email. Empty where the email gave none. It is never mixed with the estimate.",
          ],
          [
            "Bank check",
            "Match when the two balances are the same. Differs when they are not, so a notification may be missing.",
          ],
        ],
      ],
      [
        "How the figures are worked out",
        [
          [
            "Where they come from",
            "The bank’s own notification emails. A payment is counted once, however many emails the bank sent about it.",
          ],
          [
            "Formulas",
            "Totals, shares and daily figures are formulas over the Transactions sheet. If you change an amount there, they follow. The balances in that sheet come from the app and do not.",
          ],
        ],
      ],
      [
        "What is not in it",
        [
          [
            "Failed payments",
            !whole
              ? "Payments that failed are not listed, because no money moved."
              : failed.length
                ? `${failed
                    .slice(0, 10)
                    .map((r) => `${r.reference}, ${naira(r.amount)} on ${moment(r.at)} (${r.why})`)
                    .join("; ")}${failed.length > 10 ? `; and ${failed.length - 10} more` : ""}. No money moved.`
                : "There were none.",
          ],
          ...(x.held
            ? [
                [
                  "Waiting for review",
                  `${count(x.held, "notification")} in the app could not be read with certainty and ${x.held === 1 ? "waits" : "wait"} for a person to review. ${x.held === 1 ? "It is" : "They are"} not in this file.`,
                ] as [string, string],
              ]
            : []),
          ["Other money", "Cash, and accounts that are not listed above. This file is not a bank statement."],
        ],
      ],
    ];
  book.sheet(NAME.about, { widths, tab: C.strong, footer: p.subject, onePage: true, upright: true }, (s) => {
    masthead(s, widths, NAME.about, `${title}, ${when}`);
    for (const [heading, rows] of parts) {
      s.skip(14);
      s.add([null, { value: heading, style: S.heading }], 22);
      for (const [i, [term, said]] of rows.entries()) {
        const line = { ...hair, ...(i ? {} : { top: { style: "thin" as const, color: C.strong } }) };
        s.add(
          [
            null,
            { value: term, style: { bold: true, line, align: "left", indent: 1 } },
            { value: said, style: { wrap: true, line, align: "left", indent: 1 } },
          ],
          7 + 13 * lines(said, 122),
        );
      }
    }
  });
}
