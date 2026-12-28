import { cookies } from "next/headers";
import { Suspense } from "react";
import { AppSidebar } from "@/components/app-sidebar";
import { Chat } from "@/components/chat";
import { MailWatch } from "@/components/mail-watch";
import { TabBar, TopBar, type Place } from "@/components/nav";
import { PaletteProvider } from "@/components/palette";
import { PortfolioProvider } from "@/components/portfolio";
import { ProgressLine } from "@/components/progress-line";
import { SidebarProvider } from "@/components/ui/sidebar";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { suggestions } from "@/lib/suggest";
import { cashNow } from "@/lib/words";
import { aiOn } from "@/server/ai/openrouter";
import { currentViewer } from "@/server/auth";
import { mailboxesDue, myBooks, myMailboxes, myWorkspaces, waiting } from "@/server/view";

const MOST = 8;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const v = await currentViewer();
  // Each page sends people who are not signed in to the sign-in page, with the way back.
  if (!v) return children;
  const [now, books, portfolios, mailboxes, jar] = await Promise.all([
      waiting(v),
      myBooks(v),
      myWorkspaces(v),
      myMailboxes(v),
      cookies(),
    ]),
    lead = v.role === "lead",
    // For someone who watches one company, that company's page is the dashboard.
    single = !lead && books.length === 1,
    places: Place[] = [
      { href: "/", label: "Dashboard", icon: "dashboard", bar: true, also: single ? ["/companies"] : [] },
      ...(single ? [] : [{ href: "/companies", label: "Companies", icon: "building" as const }]),
      { href: "/transactions", label: "Transactions", icon: "list", bar: true },
      {
        href: "/alerts",
        label: "Risk alerts",
        short: "Alerts",
        icon: "alert",
        count: now.alerts,
        of: "outstanding",
        hot: true,
        bar: true,
      },
      { href: "/insights", label: "AI insights", icon: "compass", bar: true },
      { href: "/report", label: "Reports", icon: "file", bar: !lead },
      ...(lead
        ? [
            {
              href: "/import",
              label: "Import notifications",
              short: "Import",
              icon: "inbox" as const,
              count: now.held,
              of: "to review",
              also: ["/held", "/setup", "/emails"],
              bar: true,
            },
          ]
        : []),
      { href: "/settings", label: "Settings", icon: "sliders" },
    ];
  return (
    <TooltipProvider>
      <PortfolioProvider id={v.institutionId} name={v.institution}>
        <SidebarProvider defaultOpen={jar.get("sidebar_state")?.value !== "false"}>
          <PaletteProvider
            pages={places.map(({ href, label, icon }) => ({ href, label, icon }))}
            questions={suggestions(books).slice(0, 3)}
          >
            <a
              className="absolute top-2 -left-full z-60 rounded-sm bg-marker px-4 py-2 font-semibold focus:left-4"
              href="#main"
            >
              Skip to content
            </a>
            <Suspense>
              <ProgressLine />
            </Suspense>
            <AppSidebar
              places={places}
              companies={books.slice(0, MOST).map((b) => ({
                id: b.id,
                name: b.name,
                total: cashNow(b),
                floor: b.limits.floor,
              }))}
              all={books.length}
              portfolios={portfolios}
              open={{ id: v.institutionId, name: v.institution }}
              person={{ name: v.name, email: v.email, role: lead ? "Every company" : "Assigned companies only" }}
              lead={lead}
            />
            <div className="flex min-w-0 flex-1 flex-col">
              <TopBar />
              {/* Pages lay themselves out by the room beside the menu, not by the size of the screen. */}
              <main id="main" className="@container w-full flex-1 pb-36 lg:pb-24">
                {children}
              </main>
            </div>
            <TabBar places={places} />
            <Chat
              // Another portfolio has another conversation.
              key={v.institutionId}
              portfolio={v.institutionId}
              companies={books.map((b) => ({ id: b.id, name: b.name }))}
              questions={suggestions(books)}
              on={aiOn()}
              ready={books.some((b) => b.entries.length)}
              lead={lead}
            />
          </PaletteProvider>
        </SidebarProvider>
        <Toaster />
        {mailboxes.some((m) => !m.pausedAt && !m.stopped) && (
          <MailWatch key={v.institutionId} due={mailboxesDue(mailboxes)} />
        )}
      </PortfolioProvider>
    </TooltipProvider>
  );
}
