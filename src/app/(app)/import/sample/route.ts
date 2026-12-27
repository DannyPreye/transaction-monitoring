import { sampleMailbox } from "@/lib/sample";
import { currentViewer } from "@/server/auth";

/** The made-up test emails, as a mailbox file. */
export async function GET() {
  if (!(await currentViewer())) return new Response("Sign in first.", { status: 401 });
  return new Response(sampleMailbox(), {
    headers: {
      "content-type": "application/mbox",
      "content-disposition": 'attachment; filename="made-up-test-emails.mbox"',
      "cache-control": "no-store",
    },
  });
}
