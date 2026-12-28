import { NOTE } from "@/lib/clock";
import { cloudflare } from "@/lib/cloudflare";

/** Says whether there are mailboxes for the clock to read. Anywhere but on Cloudflare there is no clock to tell. */
export async function tellClock(some: boolean) {
  const notes = cloudflare()?.env.NOTES;
  try {
    await (some ? notes?.put(NOTE, "yes") : notes?.delete(NOTE));
  } catch (e) {
    // Reading is late then, and not lost: open pages ask for it too, and they tell the clock again.
    console.error("The clock could not be told about the mailboxes", e);
  }
}
