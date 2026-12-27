"use client";
import Link from "./link";
import { naira, type Direction, type Kobo } from "@/lib/money";
import { momentShort } from "@/lib/time";
import { Icon } from "./icons";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "./ui/hover-card";
import { lightUp } from "./waterline";

export type Chip = {
  id: string;
  reference: string;
  kind: Direction;
  amount: Kobo;
  who: string;
  /** Milliseconds, so it travels to the browser as a plain number. */ at: number;
  /** The estimated balance after it. */ total: Kobo;
  /** Set for a payment the bank refused: where its alert is. No money moved, so it has no record of its own. */
  refused?: string;
};
/**
 * A transaction's reference, wherever it is mentioned. Pointing at it shows the transaction and lights it up on any
 * chart on the page. Choosing it opens the record with its source email.
 */
export function RefChip({ chip: c }: { chip: Chip }) {
  return (
    <HoverCard openDelay={120} closeDelay={60} onOpenChange={(open) => lightUp(open ? [c.id] : [])}>
      <HoverCardTrigger asChild>
        <Link
          href={c.refused ?? `/transactions/${c.id}`}
          onFocus={() => lightUp([c.id])}
          onBlur={() => lightUp([])}
          className="code inline-flex h-6 items-center rounded-sm border border-line-strong bg-card px-1.5 text-xs text-foreground hover:border-water hover:bg-accent pointer-coarse:h-8 pointer-coarse:px-2"
        >
          {c.reference}
        </Link>
      </HoverCardTrigger>
      <HoverCardContent className="w-64 p-3.5 text-meta">
        <div className="fig flex items-center gap-1.5 text-xl">
          <Icon
            name={c.refused ? "ban" : c.kind === "credit" ? "in" : "out"}
            size={20}
            className={c.refused ? "text-risk" : c.kind === "credit" ? "text-water" : "text-buoy"}
          />
          {!c.refused && (c.kind === "credit" ? "+" : "−")}
          {naira(c.amount)}
        </div>
        <div className="mt-2 font-semibold">{c.who}</div>
        <div className="num text-muted-foreground">{momentShort(new Date(c.at))}</div>
        <div className="num mt-2 border-t pt-2 text-muted-foreground">
          {c.refused ? "The payment failed. No money moved." : `Estimated balance after: ${naira(c.total)}`}
        </div>
      </HoverCardContent>
    </HoverCard>
  );
}
