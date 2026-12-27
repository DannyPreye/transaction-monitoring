"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

/** A line of water along the top while the next page is on its way, so a click never seems to do nothing. */
export function ProgressLine() {
  const at = `${usePathname()}?${useSearchParams()}`,
    [from, setFrom] = useState<string | null>(null);
  useEffect(() => {
    let end: ReturnType<typeof setTimeout>;
    const clicked = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (a.origin !== location.origin || a.target === "_blank" || a.hasAttribute("download")) return;
      if (a.pathname + a.search === location.pathname + location.search) return;
      setFrom(at);
      clearTimeout(end);
      // A click that leads nowhere must not leave the line behind.
      end = setTimeout(() => setFrom(null), 12_000);
    };
    document.addEventListener("click", clicked);
    return () => {
      document.removeEventListener("click", clicked);
      clearTimeout(end);
    };
  }, [at]);
  if (from !== at) return null;
  return (
    <div aria-hidden className="no-print pointer-events-none fixed inset-x-0 top-0 z-60 h-[3px]">
      <div className="h-full origin-left animate-[rise_9s_cubic-bezier(0.05,0.7,0.1,1)_both] bg-foam" />
    </div>
  );
}
