import Link from "next/link";
import { Brand } from "@/components/brand";
import { Finder } from "@/components/finder";
import { Icon } from "@/components/icons";
import { TabBar, TopNav, type Place } from "@/components/nav";
import { Toaster } from "@/components/toaster";
import { signOut } from "@/server/actions";
import { currentViewer } from "@/server/auth";
import { waiting } from "@/server/view";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const v = await currentViewer();
  // Each page sends people who are not signed in to the sign-in page, with the way back.
  if (!v) return children;
  const now = await waiting(v),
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
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="top on-deep no-print">
        <div className="mx-auto flex h-[60px] max-w-[1360px] items-center gap-5 px-4 sm:px-6">
          <Link href="/" aria-label="Waterline, overview" className="shrink-0">
            <Brand />
          </Link>
          <TopNav places={places} />
          <div className="ml-auto min-w-0 flex-1 sm:max-w-[250px]">
            <Finder />
          </div>
          <details className="relative">
            <summary
              className="grid size-10 place-items-center rounded-[5px] hover:bg-white/10"
              aria-label={`Your account, ${v.name}`}
            >
              <Icon name="person" />
            </summary>
            <div className="card absolute right-0 mt-2 w-64 p-4 text-ink shadow-float">
              <div className="font-[640]">{v.name}</div>
              <div className="meta [overflow-wrap:anywhere]">{v.email}</div>
              <div className="meta mt-1">
                {v.institution}, {v.role === "lead" ? "all companies" : "assigned companies"}
              </div>
              <div className="mt-3 grid gap-2 border-t border-line pt-3">
                <Link href="/settings" className="btn second small">
                  Settings
                </Link>
                <form action={signOut} className="grid">
                  <button className="btn second small">
                    <Icon name="leave" size={16} />
                    Sign out
                  </button>
                </form>
              </div>
            </div>
          </details>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-[1360px] px-4 pt-6 pb-28 sm:px-6 lg:pt-8 lg:pb-14">
        {children}
      </main>
      <TabBar places={places} />
      <Toaster />
    </>
  );
}
