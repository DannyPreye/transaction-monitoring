import { bankName } from "@/lib/banks";
import { categoryOf } from "@/lib/category";
import { csvLine } from "@/lib/csv";
import { filtersOf, fits } from "@/lib/filters";
import { counterpartyOf, typeName } from "@/lib/rules";
import { clock, dayOf } from "@/lib/time";
import { currentViewer } from "@/server/auth";
import { siteUrl } from "@/server/site";
import { myBooks } from "@/server/view";

/** The register as a file, narrowed down the same way as on the page. Only companies this person may see. */
export async function GET(req: Request) {
  const v = await currentViewer();
  if (!v) return new Response("Sign in first.", { status: 401 });
  const f = filtersOf(Object.fromEntries(new URL(req.url).searchParams)),
    home = siteUrl(),
    naira = (kobo: number | null) => (kobo === null ? null : kobo / 100),
    lines = (await myBooks(v))
      .flatMap((b) =>
        b.entries
          .filter((e) => fits(f, b.id, e))
          .map((e) => ({ b, e, a: b.accounts.find((x) => x.id === e.accountId)! })),
      )
      .sort((x, y) => x.e.at.getTime() - y.e.at.getTime())
      .map(({ b, e, a }) =>
        csvLine([
          b.name,
          bankName(a.bank),
          a.last4,
          dayOf(e.at),
          clock(e.at),
          typeName(e.kind),
          naira(e.amount),
          e.about,
          counterpartyOf(e)?.name ?? null,
          categoryOf(e).name,
          e.reference,
          naira(e.reported),
          naira(e.estimate),
          `${home}/transactions/${e.id}#email`,
        ]),
      ),
    head = csvLine([
      "Portfolio company",
      "Bank",
      "Account ends in",
      "Date",
      "Time (WAT)",
      "Type",
      "Amount (NGN)",
      "Description",
      "Counterparty",
      "Category",
      "Transaction reference",
      "Bank-reported balance (NGN)",
      "Estimated balance (NGN)",
      "Original notification",
    ]);
  // The mark at the start tells Excel that the file is UTF-8.
  return new Response("\ufeff" + head + lines.join(""), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="transactions.csv"',
      "cache-control": "no-store",
    },
  });
}
