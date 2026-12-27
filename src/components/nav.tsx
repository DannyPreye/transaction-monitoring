"use client";
import { useLinkStatus } from "next/link";
import Link from "./link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "./icons";
import { Badge } from "./ui/badge";

export type Place = {
  href: string;
  label: string;
  icon: IconName;
  count?: number;
  hot?: boolean;
  /** Other addresses that belong to this place. */ also?: string[];
  /** Left out of the bar on a phone, which has room for five. */ wideOnly?: boolean;
};
function useCurrent(places: Place[]) {
  const path = usePathname(),
    under = (h: string) => (h === "/" ? path === "/" : path === h || path.startsWith(`${h}/`));
  return places.find((p) => under(p.href) || p.also?.some(under))?.href;
}
/** Shows straight away that a page is on its way. */
function Loading({ className = "" }: { className?: string }) {
  const { pending } = useLinkStatus();
  return pending ? <span aria-hidden className={`h-1 animate-pulse bg-foam ${className}`} /> : null;
}
const Count = ({ p, className = "" }: { p: Place; className?: string }) =>
  p.count ? (
    <Badge variant={p.hot ? "hot" : "count"} className={className}>
      {p.count}
      <span className="sr-only"> waiting</span>
    </Badge>
  ) : null;

export function TopNav({ places }: { places: Place[] }) {
  const now = useCurrent(places);
  return (
    <nav className="hidden self-stretch lg:flex" aria-label="Main">
      {places.map((p) => (
        <Link
          key={p.href}
          href={p.href}
          aria-current={now === p.href ? "page" : undefined}
          className="relative inline-flex items-center gap-2 px-3.5 font-medium whitespace-nowrap text-deep-text hover:text-white aria-[current]:text-white aria-[current]:after:absolute aria-[current]:after:inset-x-2.5 aria-[current]:after:bottom-0 aria-[current]:after:h-1 aria-[current]:after:bg-foam"
        >
          {p.label}
          <Count p={p} />
          <Loading className="absolute inset-x-2.5 bottom-0" />
        </Link>
      ))}
    </nav>
  );
}
/** The same places at the bottom of a phone, within reach of a thumb. */
export function TabBar({ places }: { places: Place[] }) {
  const now = useCurrent(places);
  return (
    <nav
      aria-label="Main"
      className="no-print fixed inset-x-0 bottom-0 z-30 grid auto-cols-fr grid-flow-col border-t border-line-strong bg-card pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      {places
        .filter((p) => !p.wideOnly)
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
            {p.label}
            <Loading className="absolute inset-x-3 top-0" />
          </Link>
        ))}
    </nav>
  );
}
