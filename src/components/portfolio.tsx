"use client";
import { createContext, useContext, useEffect } from "react";
import { toast } from "sonner";

const Open = createContext<string | null>(null);
/** The portfolio this page was drawn for. Forms send it along, so nothing lands in the wrong books. */
export const useOpenPortfolio = () => useContext(Open);

/** Tells the other tabs which portfolio is open now. A tab that still shows another one says so. */
export function PortfolioProvider({ id, name, children }: { id: string; name: string; children: React.ReactNode }) {
  useEffect(() => {
    if (!("BroadcastChannel" in window)) return;
    const line = new BroadcastChannel("portfolio");
    line.onmessage = (e: MessageEvent<{ id: string; name: string }>) => {
      if (e.data.id === id) return;
      toast.warning(`“${e.data.name}” was opened in another tab. This page still shows “${name}”.`, {
        id: "portfolio",
        duration: Infinity,
        // The whole page has to be drawn again, menu and all, so this is not a move within the app.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        action: { label: "Reload", onClick: () => window.location.assign("/") },
      });
    };
    line.postMessage({ id, name });
    return () => line.close();
  }, [id, name]);
  return <Open value={id}>{children}</Open>;
}
