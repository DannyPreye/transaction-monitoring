"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { toast } from "sonner";
import { count } from "@/lib/money";

const TEN_MINUTES = 10 * 60_000;
/** While somebody has the app open, looks for new bank emails every ten minutes, and says so when there are any. */
export function MailWatch({ due }: { due: boolean }) {
  const router = useRouter();
  useEffect(() => {
    let last = due ? 0 : Date.now();
    const check = async () => {
      if (document.visibilityState !== "visible" || Date.now() - last < TEN_MINUTES) return;
      last = Date.now();
      try {
        const res = await fetch("/api/mailbox/check", { method: "POST" });
        if (!res.ok) return;
        const { emails, failed } = (await res.json()) as { emails: number; failed: number };
        if (emails) toast.success(`${count(emails, "new bank email")} read. The figures are up to date.`);
        if (emails || failed) router.refresh();
      } catch {
        // No connection at this moment. The next check does it.
      }
    };
    void check();
    const often = setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(often);
      document.removeEventListener("visibilitychange", check);
    };
  }, [due, router]);
  return null;
}
