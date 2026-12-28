import { transactionsBook } from "@/lib/excel/transactions";
import { filtersOf } from "@/lib/filters";
import { asFile, toSave } from "@/server/files";
import { siteUrl } from "@/server/site";
import { myBooks, waiting } from "@/server/view";

const EXCEL = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** The register as an Excel workbook, narrowed down the same way as on the page. Only companies this person may see. */
export const GET = (req: Request) =>
  toSave(async (v) => {
    const [books, { held }] = await Promise.all([myBooks(v), waiting(v)]),
      { bytes, name } = transactionsBook({
        institution: v.institution,
        by: v.name,
        at: new Date(),
        home: siteUrl(),
        books,
        filters: filtersOf(Object.fromEntries(new URL(req.url).searchParams)),
        held,
      });
    return asFile(bytes, EXCEL, name);
  });
