"use client";
import { useLinkStatus } from "next/link";
import Link from "./link";
import { usePathname } from "next/navigation";
import { Brand } from "./brand";
import { Icon, type IconName } from "./icons";
import { usePalette } from "./palette";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { useSidebar } from "./ui/sidebar";

export type Place = {
  href: string;
  label: string;
  /** For the bar on a phone, where there is little room. */ short?: string;
  icon: IconName;
  count?: number;
  /** What the count is of, for a screen reader. */ of?: string;
  hot?: boolean;
  /** Other addresses that belong to this place. */ also?: string[];
  /** One of the five in the bar on a phone. */ bar?: boolean;
};
export function useCurrent(places: Place[]) {
  const path = usePathname(),
    under = (h: string) => (h === "/" ? path === "/" : path === h || path.startsWith(`${h}/`));
  return places.find((p) => under(p.href) || p.also?.some(under))?.href;
}
/** Shows straight away that a page is on its way. */
export function Loading({ className = "" }: { className?: string }) {
  const { pending } = useLinkStatus();
  return pending ? <span aria-hidden className={`animate-pulse bg-foam ${className}`} /> : null;
}
export const Count = ({ p, className = "" }: { p: Place; className?: string }) =>
  p.count ? (
    <Badge variant={p.hot ? "hot" : "count"} className={className}>
      {p.count}
      <span className="sr-only"> {p.of}</span>
    </Badge>
  ) : null;

/** Above the page on a phone or tablet: the menu, and the search box. */
export function TopBar() {
  const { toggleSidebar } = useSidebar(),
    find = usePalette(),
    look = "text-white hover:bg-white/10 hover:text-white";
  return (
    <header className="on-deep no-print sticky top-0 z-30 flex h-14 items-center gap-1 bg-deep px-2 text-white lg:hidden">
      <Button variant="ghost" size="icon" aria-label="Open the menu" className={look} onClick={toggleSidebar}>
        <Icon name="menu" size={22} />
      </Button>
      <Link href="/" aria-label="Waterline, dashboard" className="px-1">
        <Brand />
      </Link>
      <Button variant="ghost" size="icon" aria-label="Find or ask" className={`ml-auto ${look}`} onClick={find}>
        <Icon name="search" size={21} />
      </Button>
    </header>
  );
}

/** The main places at the bottom of a phone, within reach of a thumb. The menu has the rest. */
export function TabBar({ places }: { places: Place[] }) {
  const now = useCurrent(places);
  return (
    <nav
      aria-label="Main places"
      className="no-print fixed inset-x-0 bottom-0 z-30 grid auto-cols-fr grid-flow-col border-t border-line-strong bg-card pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      {places
        .filter((p) => p.bar)
        .map((p) => (
          <Link
            key={p.href}
            href={p.href}
            aria-current={now === p.href ? "page" : undefined}
            className="relative grid min-h-15 content-center justify-items-center gap-[3px] text-[0.6875rem] font-semibold text-muted-foreground aria-[current]:text-water-dark aria-[current]:shadow-[inset_0_3px_var(--color-water)]"
          >
            <span className="relative">
              <Icon name={p.icon} size={22} />
              <Count p={p} className="absolute -top-2 left-3.5 min-w-4.5 px-1 py-px text-[0.6875rem]" />
            </span>
            {p.short ?? p.label}
            <Loading className="absolute inset-x-3 top-0 h-1" />
          </Link>
        ))}
    </nav>
  );
}
