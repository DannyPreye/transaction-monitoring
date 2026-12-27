import Link from "@/components/link";
import { Suspense } from "react";
import { AccountMenu } from "@/components/account-menu";
import { Brand } from "@/components/brand";
import { TabBar, TopNav, type Place } from "@/components/nav";
import { Palette } from "@/components/palette";
import { ProgressLine } from "@/components/progress-line";
import { Toaster } from "@/components/ui/sonner";
import { suggestions } from "@/lib/suggest";
import { currentViewer } from "@/server/auth";
import { myBooks, waiting } from "@/server/view";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const v = await currentViewer();
  // Each page sends people who are not signed in to the sign-in page, with the way back.
  if (!v) return children;
  const [now, books] = await Promise.all([waiting(v), myBooks(v)]),
    places: Place[] = [
      { href: "/", label: "Overview", icon: "tide", also: ["/companies", "/report"] },
      { href: "/transactions", label: "Transactions", icon: "list" },
      { href: "/alerts", label: "Alerts", icon: "alert", count: now.alerts, hot: true },
      ...(v.role === "lead"
        ? [{ href: "/import", label: "Import", icon: "inbox" as const, count: now.held, also: ["/held"] }]
        : []),
      { href: "/ask", label: "Ask", icon: "compass" },
      { href: "/settings", label: "Settings", icon: "sliders", wideOnly: true },
    ];
  return (
    <>
      <a
        className="absolute top-2 -left-full z-60 rounded-sm bg-marker px-4 py-2 font-semibold focus:left-4"
        href="#main"
      >
        Skip to content
      </a>
      <Suspense>
        <ProgressLine />
      </Suspense>
      <header className="on-deep no-print sticky top-0 z-30 bg-deep text-white">
        <div className="mx-auto flex h-15 max-w-[1360px] items-center gap-4 px-4 sm:gap-5 sm:px-6">
          <Link href="/" aria-label="Waterline, overview" className="shrink-0">
            <Brand />
          </Link>
          <TopNav places={places} />
          <div className="ml-auto min-w-0 flex-1 sm:max-w-60">
            <Palette
              pages={places.map(({ href, label, icon }) => ({ href, label, icon }))}
              questions={suggestions(books).slice(0, 3)}
            />
          </div>
          <AccountMenu
            name={v.name}
            email={v.email}
            place={`${v.institution}, ${v.role === "lead" ? "all companies" : "assigned companies only"}`}
          />
        </div>
      </header>
      <main id="main" className="pb-28 lg:pb-14">
        {children}
      </main>
      <TabBar places={places} />
      <Toaster />
    </>
  );
}
