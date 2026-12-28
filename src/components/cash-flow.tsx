import { blocks, each, type Block } from "@/lib/chart";
import type { Day } from "@/lib/ledger";
import { naira, nairaChange } from "@/lib/money";
import { dayShort } from "@/lib/time";
import { DayBars } from "./day-bars";
import { Fit, Panel, TIGHT } from "./parts";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { Key, Waterline } from "./waterline";

const Dot = ({ tone }: { tone: string }) => <i aria-hidden className={`size-2.5 rounded-[2px] ${tone}`} />;

/**
 * How cash moved over time. The balance is on top and each day's inflows and outflows are under it, on the same days,
 * so it shows which movement changed the level. The same figures are there as a table.
 */
export function CashFlow({
  chart,
  days,
  company,
}: {
  chart: Omit<React.ComponentProps<typeof Waterline>, "height" | "above">;
  days: Day[];
  company?: string;
}) {
  const floor = chart.floor ?? 0,
    [wide, small] = [blocks(days), blocks(days, "phone")],
    // More days than a phone has room for are put together there.
    bars: [Block[], string][] =
      wide.length === small.length
        ? [[wide, ""]]
        : [
            [wide, "max-sm:hidden"],
            [small, "sm:hidden"],
          ];
  return (
    <Panel id="trend" title="Cash flow trend" note="Choose a day, or drag across several, to see their transactions">
      <h3 className="mb-3 text-meta font-semibold">Estimated balance</h3>
      <Waterline {...chart} height={150} above />
      {(chart.flags?.length ?? 0) > 0 && (
        <div className="mt-2 sm:pl-[60px]">
          <Key floor={floor > 0} flags={chart.flags!} />
        </div>
      )}
      {bars.map(([list, where]) => (
        <div key={where} className={where}>
          <h3 className="mt-5 mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-meta font-semibold">
            <span className="flex items-center gap-1.5">
              <Dot tone="bg-water" /> Inflows
            </span>
            <span className="flex items-center gap-1.5">
              <Dot tone="bg-buoy" /> Outflows
            </span>
            <span className="font-normal text-muted-foreground">{each(list)}</span>
          </h3>
          <DayBars blocks={list} half={52} filters={company ? { company } : {}} />
        </div>
      ))}
      <details className="mt-4">
        <summary className="link w-fit">Show the figures for each day</summary>
        <div className="-mx-5 mt-3 max-h-120 overflow-y-auto max-sm:-mx-4">
          <Table className={TIGHT}>
            <TableHeader>
              <TableRow>
                <TableHead>Day</TableHead>
                <TableHead className="text-right">Inflows</TableHead>
                <TableHead className="text-right">Outflows</TableHead>
                <TableHead className="text-right max-sm:hidden">Net cash flow</TableHead>
                <TableHead className={`text-right max-sm:hidden ${company ? "@max-[74rem]:hidden" : ""}`}>
                  Transactions
                </TableHead>
                {company && <TableHead className="text-right">Lowest balance</TableHead>}
                <TableHead className="text-right">Balance at the end</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {days.map((d) => (
                <TableRow key={d.day}>
                  <TableCell className="num">{dayShort(d.day)}</TableCell>
                  <TableCell className="num text-right">
                    <Fit kobo={d.moneyIn} />
                  </TableCell>
                  <TableCell className="num text-right">
                    <Fit kobo={d.moneyOut} />
                  </TableCell>
                  <TableCell className="num text-right max-sm:hidden">{nairaChange(d.net)}</TableCell>
                  <TableCell className={`num text-right max-sm:hidden ${company ? "@max-[74rem]:hidden" : ""}`}>
                    {d.count}
                  </TableCell>
                  {company && (
                    <TableCell className={`num text-right ${d.low < floor ? "font-semibold text-risk" : ""}`}>
                      <Fit kobo={d.low} />
                    </TableCell>
                  )}
                  <TableCell className={`num text-right ${d.close < floor ? "font-semibold text-risk" : ""}`}>
                    <Fit kobo={d.close} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </details>
      {floor > 0 && (
        <p className="sr-only">The dashed line on the chart is the minimum liquidity threshold, {naira(floor)}.</p>
      )}
    </Panel>
  );
}
