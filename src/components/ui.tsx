import Link from "next/link";
import { naira, type Direction, type Kobo } from "@/lib/money";
import type { Severity } from "@/lib/rules";
import { Icon, type IconName } from "./icons";

export type Tone = "plain" | "good" | "watch" | "high" | "critical" | "ai";

export function Chip({ tone = "plain", icon, children }: { tone?: Tone; icon?: IconName; children: React.ReactNode }) {
  return (
    <span className={`chip ${tone}`}>
      {icon && <Icon name={icon} size={14} />}
      {children}
    </span>
  );
}
const LEVELS: Record<Severity, { label: string; icon: IconName }> = {
  watch: { label: "Watch", icon: "eye" },
  high: { label: "High", icon: "alert" },
  critical: { label: "Urgent", icon: "alert" },
};
export const Level = ({ of }: { of: Severity }) => (
  <Chip tone={of} icon={LEVELS[of].icon}>
    {LEVELS[of].label}
  </Chip>
);

export function LinkButton({
  href,
  icon,
  look = "",
  children,
}: {
  href: string;
  icon?: IconName;
  look?: string;
  children: React.ReactNode;
}) {
  return (
    <Link href={href} className={`btn ${look}`}>
      {icon && <Icon name={icon} size={18} />}
      {children}
    </Link>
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
      {back && (
        <Link
          href={back.href}
          className="mb-2 -ml-1 inline-flex min-h-9 items-center gap-1.5 px-1 text-sm font-[580] text-soft hover:text-ink"
        >
          <Icon name="back" size={16} />
          {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="flex min-w-0 items-center gap-4">
          {lead}
          <div className="min-w-0">
            <h1>{title}</h1>
            {sub && <div className="mt-1.5 text-soft">{sub}</div>}
          </div>
        </div>
        {actions && <div className="no-print flex flex-wrap gap-2.5">{actions}</div>}
      </div>
    </header>
  );
}

export function Card({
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
    <section className={`card ${className}`} id={id}>
      {title && (
        <div
          className={`flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 pt-4 ${flush ? "pb-3" : "pb-3.5"}`}
        >
          <div className="min-w-0">
            <h2>{title}</h2>
            {note && <p className="meta mt-0.5">{note}</p>}
          </div>
          {action}
        </div>
      )}
      <div className={flush ? "" : `px-5 pb-5 ${title ? "" : "pt-5"}`}>{children}</div>
    </section>
  );
}

/** Says plainly that there is nothing here, and what will change that. */
export function Empty({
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
    <div className="grid justify-items-center gap-1.5 px-6 py-10 text-center">
      <Icon name={icon} size={30} className="text-edge" />
      <h3 className="mt-1.5 text-[1.0625rem]">{title}</h3>
      {children && <div className="max-w-[48ch] text-soft">{children}</div>}
      {action && <div className="mt-3 flex flex-wrap justify-center gap-2.5">{action}</div>}
    </div>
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
              <dt className="text-soft">{f[0]}</dt>
              <dd className="min-w-0 text-right font-[600] [overflow-wrap:anywhere] tabular-nums">{f[1]}</dd>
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
    <span className={`inline-flex items-center gap-1.5 ${big ? "fig text-[2rem]" : "num font-[620]"}`}>
      <span className={`grid shrink-0 place-items-center ${into ? "text-water" : "text-buoy"}`}>
        <Icon name={into ? "in" : "out"} size={big ? 26 : 16} />
      </span>
      <span className="sr-only">{into ? "Money in" : "Money out"}</span>
      {into ? "+" : "−"}
      {naira(amount)}
    </span>
  );
}

export const Receipt = ({ id, reference }: { id: string; reference: string }) => (
  <Link href={`/transactions/${id}`} className="receipt">
    {reference}
  </Link>
);

/** A figure with its name above it. */
export function Stat({
  label,
  value,
  note,
  dot,
}: {
  label: string;
  value: React.ReactNode;
  note?: React.ReactNode;
  dot?: string;
}) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1.5 text-sm text-soft">
        {dot && <i className="size-2.5 rounded-[2px]" style={{ background: dot }} />}
        {label}
      </div>
      <div className="fig mt-1.5 text-[1.625rem]">{value}</div>
      {note && <div className="meta mt-1.5">{note}</div>}
    </div>
  );
}
