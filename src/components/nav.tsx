"use client";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "./icons";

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
function Loading() {
  const { pending } = useLinkStatus();
  return pending ? <span className="size-1.5 animate-pulse rounded-full bg-current" aria-hidden /> : null;
}
const Count = ({ p, className = "" }: { p: Place; className?: string }) =>
  p.count ? (
    <span className={`count ${p.hot ? "hot" : ""} ${className}`}>
      {p.count}
      <span className="sr-only"> waiting</span>
    </span>
  ) : null;

export function TopNav({ places }: { places: Place[] }) {
  const now = useCurrent(places);
  return (
    <nav className="nav" aria-label="Main">
      {places.map((p) => (
        <Link key={p.href} href={p.href} aria-current={now === p.href ? "page" : undefined}>
          {p.label}
          <Count p={p} />
          <Loading />
        </Link>
      ))}
    </nav>
  );
}
/** The same places at the bottom of a phone, within reach of a thumb. */
export function TabBar({ places }: { places: Place[] }) {
  const now = useCurrent(places);
  return (
    <nav className="tabbar no-print lg:hidden" aria-label="Main">
      {places
        .filter((p) => !p.wideOnly)
        .map((p) => (
          <Link key={p.href} href={p.href} aria-current={now === p.href ? "page" : undefined}>
            <span className="relative">
              <Icon name={p.icon} size={22} />
              <Count p={p} className="absolute -top-2 left-3.5 !h-[17px] !min-w-[17px] !text-[0.6875rem]" />
            </span>
            {p.label}
          </Link>
        ))}
    </nav>
  );
}
