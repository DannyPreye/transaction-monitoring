import { otherPortfolio } from "@/lib/sample-portfolio";
import { currentViewer } from "@/server/auth";

/** A made-up portfolio of other companies at other banks, as a ZIP like the supplied one. */
export async function GET() {
  if (!(await currentViewer())) return new Response("Sign in first.", { status: 401 });
  return new Response(Buffer.from(otherPortfolio()), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": 'attachment; filename="made-up-portfolio.zip"',
      "cache-control": "no-store",
    },
  });
}
