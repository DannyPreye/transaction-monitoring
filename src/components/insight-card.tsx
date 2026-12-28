import Link from "./link";
import type { Claim, Finding, Insight } from "@/lib/insight";
import { count } from "@/lib/money";
import { moment } from "@/lib/time";
import type { ShownInsight } from "@/server/ai/shown";
import { Icon, type IconName } from "./icons";
import { Level, LinkButton, Panel } from "./parts";
import { PlanButton } from "./plan-button";
import { Said } from "./said";
import { Alert, AlertDescription } from "./ui/alert";
import { Badge } from "./ui/badge";
import { WriteInsight } from "./write-insight";

type Part = "unusual" | "risks" | "trend" | "actions";
const PARTS: { id: Part; label: string; icon: IconName; none: string; order: string }[] = [
  {
    id: "unusual",
    label: "Unusual activity",
    icon: "jump",
    none: "Nothing out of the ordinary stands out.",
    order: "order-1",
  },
  { id: "risks", label: "Emerging risks", icon: "alert", none: "No risk is building up right now.", order: "order-2" },
  {
    id: "trend",
    label: "Cash flow trends",
    icon: "tide",
    none: "There are too few days to show a trend yet.",
    order: "order-3",
  },
  {
    id: "actions",
    label: "Recommendations",
    icon: "plan",
    none: "There is nothing to recommend right now.",
    order: "order-4",
  },
];
/** Side by side where there is room, so a short part leaves no hole under it. */
const COLUMNS: Part[][] = [
  ["unusual", "trend"],
  ["risks", "actions"],
];
type Item = Claim & Partial<Finding> & { level?: Insight["risks"][number]["level"] };

function Items({ x, part, plan }: { x: ShownInsight; part: Part; plan: boolean }) {
  const list: Item[] = x.content[part];
  return (
    <ul className="grid gap-5">
      {list.map((c, i) => {
        const to = c.refs.map((r) => x.companyOf[r]).find(Boolean);
        return (
          <li key={i} className="flex min-w-0 break-inside-avoid flex-col items-start">
            {c.title && (
              <h3 className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-base">
                {c.title}
                {c.level && <Level of={c.level} />}
              </h3>
            )}
            <p className={`max-w-[70ch] leading-[1.7] ${c.title ? "mt-1" : ""}`}>
              <Said text={c.text} refs={c.refs} chips={x.chips} />
            </p>
            {part === "actions" && plan && to && (
              <div className="mt-2.5">
                <PlanButton companyId={to} text={`${c.title}. ${c.text}`} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Says who wrote it, so nobody takes fixed rules for AI or the other way round. */
const By = ({ x }: { x: ShownInsight }) => (
  <Badge variant={x.by === "ai" ? "ai" : "plain"}>
    <Icon name={x.by === "ai" ? "compass" : "list"} size={13} />
    {x.by === "ai" ? "Written by AI" : "Written by fixed rules"}
  </Badge>
);
const Changed = () => (
  <Alert className="mb-4">
    <Icon name="clock" />
    <AlertDescription>
      The figures have changed since this was written, so parts of it may no longer hold. Have it written again.
    </AlertDescription>
  </Alert>
);

/** What was done to make sure of it, in words that do not promise more than that. */
function Checks({ x }: { x: ShownInsight }) {
  const c = x.content.checks;
  if (x.by === "rules")
    return (
      <p>
        {x.on
          ? "This summary was put together by fixed rules from the recorded figures, until AI has written one."
          : "AI is not switched on here, so fixed rules put this together from the recorded figures."}
      </p>
    );
  return (
    <>
      <p>
        Every figure comes from the app’s own calculations, and AI only explains them. {count(c.figures, "figure")} and{" "}
        {count(c.references, "reference")} in this text were looked up in the records, and all of them are there.
        {c.removed.length > 0 &&
          ` ${count(c.removed.length, "statement")} did not match, so ${c.removed.length === 1 ? "it was" : "they were"} taken out.`}{" "}
        Open the transactions before you act on it.
      </p>
      {c.removed.length > 0 && (
        <details className="mt-1">
          <summary className="link w-fit">What was taken out</summary>
          <ul className="mt-1 list-disc pl-5">
            {c.removed.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

const Lines = ({ x, large }: { x: ShownInsight; large?: boolean }) => (
  <>
    <p className={`max-w-[62ch] leading-snug font-semibold tracking-[-0.012em] ${large ? "text-xl" : "text-lg"}`}>
      <Said text={x.content.headline.text} refs={x.content.headline.refs} chips={x.chips} most={3} />
    </p>
    <p className={`mt-2.5 max-w-[85ch] leading-[1.75] ${large ? "text-base" : ""}`}>
      {x.content.summary.map((c, i) => (
        <span key={i}>
          <Said text={c.text} refs={c.refs} chips={x.chips} most={3} />{" "}
        </span>
      ))}
    </p>
  </>
);

/**
 * The insight into one company, or into the whole portfolio: a summary, unusual activity, emerging risks, cash flow
 * trends and recommendations, each with the transactions behind it. Until AI has written one, fixed rules do.
 */
export function InsightCard({
  x,
  companyId,
  name,
  paper,
}: {
  x: ShownInsight;
  companyId: string | null;
  /** The company, or the portfolio. */ name: string;
  /** In a report, where nothing can be pressed. */ paper?: boolean;
}) {
  return (
    <div className="grid grid-cols-1 gap-4">
      <Panel
        id="summary"
        title={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            Summary of {name}
            <By x={x} />
          </span>
        }
        note={x.at ? moment(x.at) : undefined}
      >
        {!paper && x.on && (x.by === "rules" || !x.current) && (
          <div className="mb-5">
            <WriteInsight
              key={companyId ?? "all"}
              companyId={companyId}
              again={x.by === "ai"}
              // The first one is written without being asked for. After that a person decides, because it costs money.
              auto={x.by === "rules"}
            />
          </div>
        )}
        {!x.current && <Changed />}
        <Lines x={x} large />
      </Panel>
      <div className="grid grid-cols-1 items-start gap-4 @4xl:grid-cols-2 print:grid-cols-1">
        {COLUMNS.map((column) => (
          <div key={column[0]} className="contents @4xl:grid @4xl:grid-cols-1 @4xl:gap-4 print:contents">
            {PARTS.filter((p) => column.includes(p.id)).map((p) => (
              <Panel
                key={p.id}
                className={p.order}
                title={
                  <span className="flex items-center gap-2.5">
                    <Icon name={p.icon} className={x.by === "ai" ? "text-rose" : "text-muted-foreground"} />
                    {p.label}
                  </span>
                }
              >
                {x.content[p.id].length ? (
                  <Items x={x} part={p.id} plan={!paper} />
                ) : (
                  <p className="text-muted-foreground">{p.none}</p>
                )}
              </Panel>
            ))}
          </div>
        ))}
      </div>
      <div className="flex items-start gap-2.5 px-1 text-meta text-muted-foreground">
        <Icon name="shield" size={18} className="mt-px" />
        <div className="max-w-[100ch] min-w-0">
          <Checks x={x} />
        </div>
      </div>
    </div>
  );
}

/** The same insight on a dashboard, short: what matters most, what to do, and the way to the rest. */
export function InsightBrief({ x, companyId }: { x: ShownInsight; companyId: string | null }) {
  const to = companyId ? `/insights?about=${companyId}` : "/insights";
  return (
    <Panel
      id="insights"
      under
      title={
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="flex items-center gap-2.5">
            <Icon name="compass" size={20} className="text-rose" />
            AI insights
          </span>
          <By x={x} />
        </span>
      }
      action={
        <LinkButton href={to} variant={x.by === "ai" ? "outline" : "ai"} size="sm">
          {x.by === "ai" ? "Open the full insight" : x.on ? "Have AI write it" : "Open the full summary"}
        </LinkButton>
      }
    >
      {!x.current && <Changed />}
      <div className="grid grid-cols-1 gap-x-10 gap-y-6 @5xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="min-w-0">
          <Lines x={x} />
        </div>
        {x.content.actions.length > 0 && (
          <div className="min-w-0">
            <h3 className="mb-2.5">Recommendations</h3>
            <ol className="rows">
              {x.content.actions.slice(0, 3).map((a, i) => (
                <li key={i} className="flex gap-3 py-2.5 first:pt-0 last:pb-0">
                  <span className="fig pt-1 text-base text-muted-foreground">{i + 1}</span>
                  <span className="min-w-0">
                    <Link href={to} className="inline-block min-h-6 font-medium hover:underline">
                      {a.title}
                    </Link>
                    <span className="block text-meta text-muted-foreground">
                      <Said text={a.text} chips={x.chips} />
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </Panel>
  );
}
