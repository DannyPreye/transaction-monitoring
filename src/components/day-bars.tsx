"use client";
import Link from "next/link";
import { useState } from "react";
import type { Block } from "@/lib/chart";
import { count, nairaChange, nairaShort } from "@/lib/money";
import { dayLong, dayShort } from "@/lib/time";
import { Scale } from "./scale";

/** Money in above the line and money out below it, for each day. Choosing a day opens its transactions. */
export function DayBars({ blocks, half = 84, company }: { blocks: Block[]; half?: number; company?: string }) {
  const [on, setOn] = useState<number | null>(null),
    most = Math.max(1, ...blocks.flatMap((b) => [b.moneyIn, b.moneyOut])),
    size = (v: number) => (v ? Math.max(2, (half * v) / most) : 0),
    active = on === null ? null : blocks[on];
  return (
    <div className="pl-[46px]">
      <div className="relative" onPointerLeave={() => setOn(null)}>
        <span className="depth" style={{ left: -46, width: 40, top: 6, textAlign: "right" }}>
          {nairaShort(most)}
        </span>
        <span className="depth" style={{ left: -46, width: 40, top: half * 2 - 4, textAlign: "right" }}>
          {nairaShort(most)}
        </span>
        <div className="flex" style={{ height: half * 2 + 2 }}>
          {blocks.map((b, i) => (
            <Link
              key={b.first}
              href={`/transactions?from=${b.first}&to=${b.last}${company ? `&company=${company}` : ""}`}
              aria-label={`${b.first === b.last ? dayLong(b.first) : `${dayShort(b.first)} to ${dayShort(b.last)}`}: ${nairaShort(b.moneyIn)} in, ${nairaShort(b.moneyOut)} out, ${count(b.count, "transaction")}`}
              className="group relative flex-1"
              onPointerEnter={() => setOn(i)}
              onFocus={() => setOn(i)}
              onBlur={() => setOn(null)}
            >
              <span className={`absolute inset-0 ${on === i ? "bg-mist" : ""}`} />
              <span
                className="absolute left-1/2 w-[62%] max-w-6 -translate-x-1/2 rounded-t-[4px] bg-water"
                style={{ height: size(b.moneyIn), bottom: half + 2 }}
              />
              <span
                className="absolute left-1/2 w-[62%] max-w-6 -translate-x-1/2 rounded-b-[4px] bg-buoy"
                style={{ height: size(b.moneyOut), top: half + 2 }}
              />
            </Link>
          ))}
        </div>
        <span className="pointer-events-none absolute inset-x-0 h-px bg-edge" style={{ top: half }} />
        {active && (
          <div
            className="tip num"
            style={{
              left: `${((on! + 0.5) / blocks.length) * 100}%`,
              top: 0,
              transform: `translate(${on! / blocks.length > 0.5 ? "calc(-100% - 22px)" : "22px"}, 0)`,
            }}
          >
            <div className="text-deep-text">
              {active.first === active.last
                ? dayLong(active.first)
                : `${dayShort(active.first)} to ${dayShort(active.last)}`}
            </div>
            <div className="mt-1 grid grid-cols-[auto_auto] gap-x-4">
              <span>In</span>
              <span className="text-right font-[620]">{nairaShort(active.moneyIn)}</span>
              <span>Out</span>
              <span className="text-right font-[620]">{nairaShort(active.moneyOut)}</span>
              <span>Net</span>
              <span className="text-right font-[620]">{nairaChange(active.moneyIn - active.moneyOut, true)}</span>
            </div>
            <div className="mt-1 text-deep-text">{count(active.count, "transaction")}</div>
          </div>
        )}
      </div>
      <Scale blocks={blocks} />
    </div>
  );
}
