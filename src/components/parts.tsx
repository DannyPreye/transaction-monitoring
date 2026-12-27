import Link from "next/link";
import { naira, nairaShort, type Direction, type Kobo } from "@/lib/money";
import type { Severity } from "@/lib/rules";
import { Icon, type IconName } from "./icons";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "./ui/empty";

const LEVELS: Record<Severity, { label: string; icon: IconName }> = {
  watch: { label: "Watch", icon: "eye" },
  high: { label: "High", icon: "alert" },
  critical: { label: "Urgent", icon: "alert" },
};
/** How serious an alert is, in words and a picture as well as a colour. */
export const Level = ({ of }: { of: Severity }) => (
  <Badge variant={of}>
    <Icon name={LEVELS[of].icon} />
    {LEVELS[of].label}
  </Badge>
);

export function LinkButton({
  href,
  icon,
  children,
  ...rest
}: { href: string; icon?: IconName } & Omit<React.ComponentProps<typeof Button>, "asChild">) {
  return (
    <Button asChild {...rest}>
      <Link href={href}>
        {icon && <Icon name={icon} />}
        {children}
      </Link>
    </Button>
  );
}

/** The top of every page: where you are, what it is, and what you can do here. */
export function PageHead({
  title,
  sub,
  back,
  lead,
  actions,
}: {
  title: React.ReactNode;
  sub?: React.ReactNode;
  back?: { href: string; label: string };
  lead?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <header className="mb-6">
      {back && <BackLink {...back} />}
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="flex min-w-0 items-center gap-4">
          {lead}
          <div className="min-w-0">
            <h1>{title}</h1>
            {sub && <div className="mt-1.5 text-muted-foreground">{sub}</div>}
          </div>
        </div>
        {actions && <div className="no-print flex flex-wrap gap-2.5">{actions}</div>}
      </div>
    </header>
  );
}
export const BackLink = ({ href, label, deep }: { href: string; label: string; deep?: boolean }) => (
  <Link
    href={href}
    className={`no-print -ml-1 inline-flex min-h-9 items-center gap-1.5 px-1 text-meta font-medium ${deep ? "text-deep-text hover:text-white" : "mb-2 text-muted-foreground hover:text-foreground"}`}
  >
    <Icon name="back" size={16} />
    {label}
  </Link>
);

/** Views of the same page, each with its own address. */
export function LinkTabs({
  label,
  items,
}: {
  label: string;
  items: { href: string; label: string; count?: number; on: boolean }[];
}) {
  return (
    <nav aria-label={label} className="no-print flex flex-wrap gap-1 rounded-lg bg-secondary p-1">
      {items.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          scroll={false}
          aria-current={i.on ? "page" : undefined}
          className="inline-flex min-h-8.5 items-center gap-2 rounded-md px-3 font-medium text-muted-foreground hover:text-foreground aria-[current]:bg-card aria-[current]:text-foreground aria-[current]:shadow-sm pointer-coarse:min-h-10"
        >
          {i.label}
          {i.count !== undefined && <span className="num text-meta text-muted-foreground">{i.count}</span>}
        </Link>
      ))}
    </nav>
  );
}

/** A titled block on a page. */
export function Panel({
  title,
  note,
  action,
  className = "",
  id,
  flush,
  children,
}: {
  title?: React.ReactNode;
  note?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  id?: string;
  /** Lets rows run to the edge. */ flush?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <Card id={id} className={`${flush ? "pb-0" : ""} ${title ? "" : flush ? "pt-0" : ""} gap-4 ${className}`}>
      {title && (
        <CardHeader>
          <CardTitle asChild>
            <h2>{title}</h2>
          </CardTitle>
          {note && <CardDescription>{note}</CardDescription>}
          {action && <CardAction>{action}</CardAction>}
        </CardHeader>
      )}
      <CardContent className={flush ? `overflow-hidden rounded-b-xl px-0 ${title ? "border-t" : "rounded-t-xl"}` : ""}>
        {children}
      </CardContent>
    </Card>
  );
}

/** An exact amount, or a short one where a phone has no room for it. */
export const Fit = ({ kobo }: { kobo: number }) => (
  <>
    <span className="sm:hidden">{nairaShort(kobo)}</span>
    <span className="max-sm:hidden">{naira(kobo)}</span>
  </>
);

/** Says plainly that there is nothing here, and what will change that. */
export function Nothing({
  icon,
  title,
  children,
  action,
}: {
  icon: IconName;
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <Empty className="py-10">
      <EmptyHeader>
        <EmptyMedia className="text-input">
          <Icon name={icon} size={30} />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {children && <EmptyDescription>{children}</EmptyDescription>}
      </EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  );
}

export type Fact = [label: React.ReactNode, value: React.ReactNode] | false | null | undefined;
export function Facts({ items, className = "" }: { items: Fact[]; className?: string }) {
  return (
    <dl className={`rows ${className}`}>
      {items.map(
        (f, i) =>
          f && (
            <div key={i} className="flex items-baseline justify-between gap-5 py-2 first:pt-0 last:pb-0">
              <dt className="text-muted-foreground">{f[0]}</dt>
              <dd className="min-w-0 text-right font-medium [overflow-wrap:anywhere] tabular-nums">{f[1]}</dd>
            </div>
          ),
      )}
    </dl>
  );
}

/** An amount with its direction. The arrow and the sign say which way it went, not only the colour. */
export function Money({ kind, amount, big }: { kind: Direction; amount: Kobo; big?: boolean }) {
  const into = kind === "credit";
  return (
    <span className={`inline-flex items-center gap-1.5 ${big ? "fig" : "num font-semibold"}`}>
      <Icon name={into ? "in" : "out"} size={big ? 28 : 16} className={into ? "text-water" : "text-buoy"} />
      <span className="sr-only">{into ? "Money in" : "Money out"}</span>
      {into ? "+" : "−"}
      {naira(amount)}
    </span>
  );
}

/** A figure with its name above it. */
export function Stat({
  label,
  value,
  note,
  dot,
  deep,
}: {
  label: string;
  value: React.ReactNode;
  note?: React.ReactNode;
  /** The colour this figure has in the chart beside it. */ dot?: string;
  deep?: boolean;
}) {
  const quiet = deep ? "text-deep-text" : "text-muted-foreground";
  return (
    <div className="min-w-0">
      <div className={`flex items-center gap-1.5 text-meta ${quiet}`}>
        {dot && <i className={`size-2.5 rounded-[2px] ${dot}`} />}
        {label}
      </div>
      <div className="fig mt-1.5 text-[1.625rem]">{value}</div>
      {note && <div className={`mt-1.5 text-meta ${quiet}`}>{note}</div>}
    </div>
  );
}
