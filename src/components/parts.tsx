import Link from "./link";
import { naira, nairaShort, type Direction, type Kobo } from "@/lib/money";
import type { Severity } from "@/lib/rules";
import { LEVEL } from "@/lib/words";
import { Icon, type IconName } from "./icons";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "./ui/empty";

/** How serious an alert is, in words and a picture as well as a colour. */
export const Level = ({ of }: { of: Severity }) => (
  <Badge variant={of}>
    <Icon name={of === "watch" ? "eye" : "alert"} />
    {LEVEL[of]}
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

/** A button for the dark band at the top of a dashboard. */
export const DeepLink = ({
  href,
  icon,
  className = "",
  children,
}: {
  href: string;
  icon: IconName;
  className?: string;
  children: React.ReactNode;
}) => (
  <Link
    href={href}
    className={`no-print inline-flex h-10 items-center gap-2 rounded-lg border border-deep-3 bg-white/6 px-3.5 text-sm font-semibold text-white hover:border-foam/60 hover:bg-white/12 max-sm:px-3 pointer-coarse:h-11 ${className}`}
  >
    <Icon name={icon} size={17} />
    {children}
  </Link>
);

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
    <nav aria-label={label} className="no-print flex w-fit flex-wrap gap-1 rounded-lg bg-secondary p-1">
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

/** For a table full of figures: less room between the columns, and headings that may take two lines. */
export const TIGHT =
  "max-sm:text-xs [&_:is(td,th)]:px-2 max-sm:[&_:is(td,th)]:px-1.5 [&_:is(td,th):first-child]:pl-5 [&_:is(td,th):last-child]:pr-5 max-sm:[&_:is(td,th):first-child]:pl-4 max-sm:[&_:is(td,th):last-child]:pr-4 [&_th]:py-2 [&_th]:whitespace-normal";
/** A size for a figure that must fit in its box, however many digits it has. */
export const figureSize = (value: string, deep?: boolean) =>
  value.length > 16
    ? "text-[1.0625rem] sm:text-lg"
    : value.length > 13
      ? "text-[1.125rem] sm:text-[1.25rem]"
      : deep
        ? "text-[1.25rem] @min-[22rem]:text-[1.4375rem] @wide:text-[1.5625rem]"
        : "text-[1.25rem] sm:text-[1.625rem]";

/** A titled block on a page. */
export function Panel({
  title,
  note,
  action,
  under,
  className = "",
  id,
  flush,
  children,
}: {
  title?: React.ReactNode;
  note?: React.ReactNode;
  action?: React.ReactNode;
  /** Puts the action under the title on a phone, for one that is a wide button. */ under?: boolean;
  className?: string;
  id?: string;
  /** Lets rows run to the edge. */ flush?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <Card id={id} className={`${flush ? "pb-0" : ""} ${title ? "" : flush ? "pt-0" : ""} gap-4 ${className}`}>
      {title && (
        <CardHeader className={under ? "max-sm:grid-cols-1!" : ""}>
          <CardTitle asChild>
            <h2>{title}</h2>
          </CardTitle>
          {note && <CardDescription>{note}</CardDescription>}
          {action && (
            <CardAction
              className={under ? "max-sm:col-start-1 max-sm:row-start-3 max-sm:mt-2 max-sm:justify-self-start" : ""}
            >
              {action}
            </CardAction>
          )}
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
/** A short value, such as an amount, stays in one piece. A long one, such as an address, may break anywhere. */
export const pieces = (value: React.ReactNode) =>
  typeof value === "string" && value.length <= 18 ? "shrink-0 whitespace-nowrap" : "min-w-0 [overflow-wrap:anywhere]";
export function Facts({ items, className = "" }: { items: Fact[]; className?: string }) {
  return (
    <dl className={`rows ${className}`}>
      {items.map(
        (f, i) =>
          f && (
            <div key={i} className="flex items-baseline justify-between gap-5 py-2 first:pt-0 last:pb-0">
              <dt className="text-muted-foreground">{f[0]}</dt>
              <dd className={`text-right font-medium tabular-nums ${pieces(f[1])}`}>{f[1]}</dd>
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
      <span className="sr-only">{into ? "Credit" : "Debit"}</span>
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
      <div className={`fig mt-1.5 ${typeof value === "string" ? figureSize(value) : "text-[1.625rem]"}`}>{value}</div>
      {note && <div className={`mt-1.5 text-meta ${quiet}`}>{note}</div>}
    </div>
  );
}
