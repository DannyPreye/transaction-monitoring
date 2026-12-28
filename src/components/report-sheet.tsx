import Link from "./link";
import { balanceDrawing, flowDrawing, type Drawing, type Ink } from "@/lib/drawing";
import type { Claim } from "@/lib/insight";
import { count } from "@/lib/money";
import { pieces } from "@/lib/pieces";
import { period, WHEN, type Block, type Cell, type Item, type Report } from "@/lib/report";
import { moment } from "@/lib/time";
import { Icon } from "./icons";
import { Level } from "./parts";
import { Badge } from "./ui/badge";

const INK: Record<Ink, { fill: string; stroke: string }> = {
  text: { fill: "fill-foreground", stroke: "stroke-foreground" },
  quiet: { fill: "fill-muted-foreground", stroke: "stroke-muted-foreground" },
  line: { fill: "fill-border", stroke: "stroke-border" },
  axis: { fill: "fill-line-strong", stroke: "stroke-line-strong" },
  water: { fill: "fill-water", stroke: "stroke-water" },
  buoy: { fill: "fill-buoy", stroke: "stroke-buoy" },
  risk: { fill: "fill-risk", stroke: "stroke-risk" },
  paper: { fill: "fill-white", stroke: "stroke-white" },
};
/** The same shapes the PDF is drawn with. */
const Picture = ({ d, about, className }: { d: Drawing; about: string; className: string }) => (
  <svg viewBox={`0 0 ${d.width} ${d.height}`} role="img" aria-label={about} className={`h-auto w-full ${className}`}>
    {d.shapes.map((s, i) =>
      "text" in s ? (
        <text
          key={i}
          x={s.x}
          y={s.y}
          fontSize={s.size}
          textAnchor={s.align === "right" ? "end" : (s.align ?? "start")}
          className={`tabular-nums ${INK[s.ink].fill} ${s.strong ? "font-semibold" : ""}`}
        >
          {s.text}
        </text>
      ) : (
        <path
          key={i}
          d={s.path}
          className={`${s.fill ? INK[s.fill].fill : "fill-none"} ${s.line ? INK[s.line].stroke : ""}`}
          fillOpacity={s.alpha}
          strokeWidth={s.line && (s.width ?? 0.5)}
          strokeDasharray={s.dash?.join(" ")}
        />
      ),
    )}
  </svg>
);
/** A wide picture where there is room, and a narrow one with letters of the same size on a phone. */
const Chart = ({ draw, about }: { draw: (width: number, height: number) => Drawing; about: string }) => (
  <>
    <Picture d={draw(560, 190)} about={about} className="max-sm:hidden" />
    <Picture d={draw(236, 150)} about={about} className="sm:hidden" />
  </>
);

/** A statement with every transaction it names as a link. Ones it rests on but does not name come after it. */
function Told({ c, r, most = 6 }: { c: Claim; r: Report; most?: number }) {
  const parts = pieces(c.text, Object.keys(r.links)),
    named = new Set(parts.flatMap((p) => (typeof p === "string" ? [] : [p.ref]))),
    to = (name: string) => (
      <Link href={r.links[name]} prefetch={false} className="link num font-semibold whitespace-nowrap">
        {name}
      </Link>
    );
  return (
    <>
      {parts.map((p, i) => (typeof p === "string" ? p : <span key={i}>{to(p.ref)}</span>))}
      {c.refs
        .filter((x) => r.links[x] && !named.has(x))
        .slice(0, most)
        .map((x) => (
          <span key={x}> {to(x)}</span>
        ))}
    </>
  );
}

function CellOf({ cell, r }: { cell: Cell; r: Report }) {
  if (typeof cell === "string") return cell;
  if (cell.level) return <Level of={cell.level} />;
  const text = (
    <span className={`${cell.tone === "risk" ? "font-semibold text-risk" : ""} ${cell.strong ? "font-semibold" : ""}`}>
      {cell.text}
    </span>
  );
  if (cell.ref && r.links[cell.ref])
    return (
      <Link href={r.links[cell.ref]} prefetch={false} className="link font-semibold whitespace-nowrap">
        {cell.text}
      </Link>
    );
  if (!cell.bar) return text;
  return (
    <span className="flex items-center justify-end gap-3">
      <span className="h-1.5 w-20 overflow-hidden rounded-r-[2px] bg-secondary max-sm:hidden">
        <span
          className={`block h-full rounded-r-[2px] ${cell.bar.kind === "credit" ? "bg-water" : "bg-buoy"}`}
          style={{ width: `${Math.max(1, Math.min(100, cell.bar.percent))}%` }}
        />
      </span>
      <span className="sm:min-w-12">{text}</span>
    </span>
  );
}

const Caption = ({ kind, no, title }: { kind: "Table" | "Figure"; no: number; title: string }) => (
  <>
    <span className="mr-2.5 text-water-dark">
      {kind} {no}
    </span>
    {title}
  </>
);
function TableOf({ b, r }: { b: Extract<Block, { is: "table" }>; r: Report }) {
  const cell = "px-2 py-2 first:pl-0 last:pr-0 align-top max-sm:px-1",
    side = (right?: boolean) => (right ? "text-right whitespace-nowrap tabular-nums" : "text-left"),
    // A narrow screen scrolls a wide table sideways, so that no figure is ever cut in two.
    least = b.columns.length > 4 ? "max-sm:min-w-[620px]" : "max-sm:text-xs";
  return (
    <figure className="mt-6 first:mt-0">
      <figcaption className="mb-1.5 text-meta font-semibold">
        <Caption kind="Table" no={b.no} title={b.title} />
        {b.columns.length > 4 && (
          <span className="block text-xs font-normal text-muted-foreground sm:hidden">
            Swipe the table to see all {b.columns.length} columns.
          </span>
        )}
      </figcaption>
      {/* The keyboard can scroll it too. */}
      <div role="region" aria-label={b.title} tabIndex={0} className="overflow-x-auto rounded-sm">
        <table className={`w-full border-collapse text-meta ${least}`}>
          {b.columns.some((c) => c.label) && (
            <thead className="border-b-[1.5px] border-foreground">
              <tr>
                {b.columns.map((c, i) => (
                  <th
                    key={i}
                    scope="col"
                    style={{ width: `${c.width}%` }}
                    className={`${cell} align-bottom! font-semibold text-muted-foreground ${c.right ? "text-right" : "text-left"}`}
                  >
                    {c.label || <span className="sr-only">What it is</span>}
                  </th>
                ))}
              </tr>
            </thead>
          )}
          <tbody>
            {b.rows.map((row, n) => (
              <tr key={n} className="border-b break-inside-avoid">
                {row.map((c, i) => (
                  <td key={i} className={`${cell} ${side(b.columns[i].right)}`}>
                    <CellOf cell={c} r={r} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {b.total && (
            <tfoot className="border-t-[1.5px] border-foreground font-semibold">
              <tr>
                {b.total.map((c, i) => (
                  <td key={i} className={`${cell} ${side(b.columns[i].right)}`}>
                    <CellOf cell={c} r={r} />
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {b.note && <p className="mt-1.5 text-xs text-muted-foreground">{b.note}</p>}
    </figure>
  );
}

function Part({ b, r }: { b: Block; r: Report }) {
  if (b.is === "heading") return <h3 className="mt-6 text-base first:mt-0">{b.text}</h3>;
  if (b.is === "text")
    return (
      <div className="mt-3 grid max-w-[74ch] gap-3 leading-[1.7] first:mt-0">
        {b.said.map((c, i) => (
          <p key={i}>
            <Told c={c} r={r} />
          </p>
        ))}
      </div>
    );
  if (b.is === "table") return <TableOf b={b} r={r} />;
  if (b.is === "balance" || b.is === "flows")
    return (
      <figure className="mt-6 first:mt-0">
        <figcaption className="mb-2.5 text-meta font-semibold">
          <Caption kind="Figure" no={b.no} title={b.title} />
        </figcaption>
        <Chart
          about={`${b.title}. The table after it has the figures.`}
          draw={(w, h) => (b.is === "balance" ? balanceDrawing(b.balance, w, h) : flowDrawing(b.flows, w, h))}
        />
      </figure>
    );
  if (b.is === "terms")
    return (
      <dl className="rows">
        {b.items.map(([term, meaning]) => (
          <div key={term} className="grid gap-x-6 py-2 sm:grid-cols-[13rem_minmax(0,1fr)]">
            <dt className="font-semibold">{term}</dt>
            <dd>{meaning}</dd>
          </div>
        ))}
      </dl>
    );
  if (b.is === "questions")
    return (
      <ol className="grid max-w-[74ch] list-decimal gap-2 pl-5 leading-[1.7] marker:font-semibold marker:text-water-dark">
        {b.items.map((c, i) => (
          <li key={i} className="pl-1.5">
            <Told c={c} r={r} />
          </li>
        ))}
      </ol>
    );
  const items = b.items as Item[];
  return (
    <ul className="grid gap-5">
      {items.map((x, i) => (
        <li key={i} className="grid gap-x-5 gap-y-1 break-inside-avoid sm:grid-cols-[6.5rem_minmax(0,1fr)]">
          {(x.level || x.when) && (
            <span className="flex items-baseline gap-2.5 sm:pt-0.5">
              {b.numbered && <span className="fig text-lg text-water-dark">{i + 1}</span>}
              {x.when && <span className="text-meta font-semibold text-muted-foreground">{WHEN[x.when]}</span>}
              {x.level && <Level of={x.level} />}
            </span>
          )}
          <div className={`min-w-0 ${x.level || x.when ? "" : "sm:col-span-2"}`}>
            <h3 className="text-base">{x.title}</h3>
            <p className="mt-0.5 max-w-[70ch] leading-[1.7]">
              <Told c={x} r={r} />
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

const idOf = (no: string) => `section-${no.toLowerCase()}`;
/** Who wrote the words, so nobody takes fixed rules for AI or the other way round. */
const By = ({ r }: { r: Report }) => (
  <Badge variant={r.words.by === "ai" ? "ai" : "plain"}>
    <Icon name={r.words.by === "ai" ? "compass" : "list"} size={13} />
    {r.words.by === "ai" ? "Written by AI" : "Written by fixed rules"}
  </Badge>
);

/** A finished report on the page: the same words, tables and charts as in its PDF. */
export function ReportSheet({ r }: { r: Report }) {
  const c = r.words.checks,
    wave = r.wave.map((v, i) => `${i ? "L" : "M"}${(i * 100) / (r.wave.length - 1)} ${30 - v * 26}`).join("");
  return (
    <article className="overflow-hidden rounded-xl border bg-card" aria-labelledby="report-title">
      <header className="relative isolate bg-deep px-8 pt-7 pb-20 text-white max-sm:px-5">
        <div className="flex items-baseline justify-between gap-4">
          <span className="font-semibold">{r.institution}</span>
          <span className="fig text-lg text-foam">Waterline</span>
        </div>
        <p className="mt-9 font-semibold text-foam">
          {r.about === "company" ? "Company monitoring report" : "Portfolio monitoring report"}
        </p>
        <h2
          id="report-title"
          className="fig mt-1 text-[2rem] leading-[1.05] [overflow-wrap:anywhere] text-white sm:text-[2.75rem]"
        >
          {r.title}
        </h2>
        <p className="mt-2 text-deep-text">{period(r.from, r.to)}</p>
        <svg
          viewBox="0 0 100 30"
          preserveAspectRatio="none"
          aria-hidden
          className="absolute inset-x-0 bottom-0 -z-10 h-16 w-full"
        >
          <path d={`${wave}L100 30L0 30Z`} className="fill-deep-3/70" />
          <path d={wave} className="fill-none stroke-water-night" vectorEffect="non-scaling-stroke" />
        </svg>
      </header>
      <div className="px-8 py-7 max-sm:px-5">
        <p className="max-w-[60ch] text-xl leading-snug font-semibold tracking-[-0.012em]">
          <Told c={r.headline} r={r} most={3} />
        </p>
        <dl className="mt-6 grid grid-cols-2 border-t sm:grid-cols-4">
          {r.glance.map((s) => (
            <div key={s.label} className="min-w-0 border-b py-3 pr-3">
              <dt className="text-xs text-muted-foreground">{s.label}</dt>
              <dd>
                <span
                  className={`fig block ${s.value.length > 13 ? "text-base" : "text-xl"} ${s.tone === "risk" ? "text-risk" : ""}`}
                >
                  {s.value}
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{s.note}</span>
              </dd>
            </div>
          ))}
        </dl>
        <div className="mt-7 grid gap-x-10 gap-y-6 sm:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
          <nav aria-label="Contents of the report">
            <h3 className="mb-2 text-base">Contents</h3>
            <ol className="grid">
              {r.sections.map((s) => (
                <li key={s.no}>
                  <a href={`#${idOf(s.no)}`} className="flex min-h-7 items-baseline gap-3 py-0.5 hover:underline">
                    <span className="num w-5 shrink-0 font-semibold text-water-dark">{s.no}</span>
                    {s.title}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
          <div>
            <h3 className="mb-2 text-base">About this report</h3>
            <dl className="grid gap-2.5">
              <div>
                <dt className="text-xs text-muted-foreground">Prepared</dt>
                <dd>
                  {moment(r.at)}, by {r.by}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Figures up to</dt>
                <dd>{moment(r.upTo)}</dd>
              </div>
              <div>
                <dt className="mb-0.5 text-xs text-muted-foreground">Words</dt>
                <dd>
                  <By r={r} />
                  <span className="mt-1 block text-meta text-muted-foreground">
                    {r.words.by === "ai"
                      ? `${count(c.figures, "figure")} and ${count(c.references, "reference")} looked up in the records. ${c.removed.length ? `${count(c.removed.length, "statement")} did not match and ${c.removed.length === 1 ? "was" : "were"} taken out.` : "Nothing had to be taken out."}`
                      : "Put together from figures the app worked out, without AI."}
                  </span>
                </dd>
              </div>
            </dl>
          </div>
        </div>
        {r.sections.map((s) => (
          <section
            key={s.no}
            id={idOf(s.no)}
            aria-labelledby={`${idOf(s.no)}-title`}
            className="mt-9 scroll-mt-4 border-t pt-7"
          >
            <h2 id={`${idOf(s.no)}-title`} className="mb-4 flex items-baseline gap-3.5 text-xl">
              <span className="fig text-water-dark">{/\D/.test(s.no) ? `Appendix ${s.no}` : s.no}</span>
              {s.title}
            </h2>
            {s.blocks.map((b, i) => (
              <Part key={i} b={b} r={r} />
            ))}
          </section>
        ))}
      </div>
    </article>
  );
}
