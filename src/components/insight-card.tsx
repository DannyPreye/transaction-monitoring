import type { Claim, Finding, Insight } from "@/lib/insight";
import { count } from "@/lib/money";
import { moment } from "@/lib/time";
import type { ShownInsight } from "@/server/ai/shown";
import { Icon } from "./icons";
import { Level } from "./parts";
import { PlanButton } from "./plan-button";
import { Said, type Chips } from "./said";
import { Alert, AlertDescription } from "./ui/alert";
import { Card } from "./ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";
import { WriteInsight } from "./write-insight";

type Part = { id: "actions" | "unusual" | "risks" | "trend"; label: string };
const PARTS: Part[] = [
  { id: "unusual", label: "Out of the ordinary" },
  { id: "risks", label: "Risks building up" },
  { id: "trend", label: "Trend" },
  { id: "actions", label: "What to do next" },
];

function Items({ x, part, plan }: { x: ShownInsight; part: Part["id"]; plan: boolean }) {
  const list: (Claim & Partial<Finding> & { level?: Insight["risks"][number]["level"] })[] = x.content[part];
  return (
    <ul className={`grid gap-x-10 gap-y-6 ${list.length > 1 ? "md:grid-cols-2 print:grid-cols-2" : ""}`}>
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
            <p className={`max-w-[70ch] leading-[1.7] ${c.title ? "mt-1" : "text-base"}`}>
              <Said text={c.text} refs={c.refs} chips={x.chips} />
            </p>
            {part === "actions" && plan && to && (
              <div className="mt-3">
                <PlanButton companyId={to} text={`${c.title}. ${c.text}`} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** What was done to make sure of it, in words that do not promise more than that. */
function Checks({ x }: { x: ShownInsight }) {
  const c = x.content.checks;
  if (x.by === "rules")
    return <p>Put together by fixed rules from the same figures as everything else here. No AI was used.</p>;
  return (
    <>
      <p>
        {count(c.figures, "figure")} and {count(c.references, "reference")} were looked up in the records, and all of
        them are there.
        {c.removed.length > 0 &&
          ` ${count(c.removed.length, "statement")} did not match, so ${c.removed.length === 1 ? "it was" : "they were"} taken out.`}{" "}
        The wording is AI’s own, so open the transactions before you act on it.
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

const Lines = ({ list, chips }: { list: Claim[]; chips: Chips }) => (
  <p className="mt-2.5 max-w-[85ch] text-base leading-[1.75]">
    {list.map((c, i) => (
      <span key={i}>
        <Said text={c.text} refs={c.refs} chips={chips} most={3} />{" "}
      </span>
    ))}
  </p>
);

/**
 * The summary of a company, or of every company. AI writes it when asked. Until then, and whenever AI is not there,
 * fixed rules write a plainer one, so this is never empty.
 */
export function InsightCard({
  x,
  companyId,
  whole,
}: {
  x: ShownInsight;
  companyId: string | null;
  /** Everything at once, for a report. */ whole?: boolean;
}) {
  const ai = x.by === "ai",
    parts = PARTS.filter((p) => x.content[p.id].length);
  return (
    <Card className="gap-0 px-5 py-5" id="summary">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <h2 className={`flex items-center gap-2.5 ${ai ? "text-rose" : ""}`}>
          <Icon name={ai ? "compass" : "list"} size={20} />
          {ai ? "What AI makes of it" : "In short"}
          {x.at && <span className="text-meta font-normal text-muted-foreground">{moment(x.at)}</span>}
        </h2>
        {x.on && (!ai || !x.current) && !whole && <WriteInsight companyId={companyId} again={ai} />}
      </div>
      {!x.current && (
        <Alert className="mb-4">
          <Icon name="clock" />
          <AlertDescription>
            The figures have changed since this was written, so parts of it may no longer hold.
          </AlertDescription>
        </Alert>
      )}
      <p className="max-w-[62ch] text-xl leading-snug font-semibold tracking-[-0.012em]">
        <Said text={x.content.headline.text} refs={x.content.headline.refs} chips={x.chips} most={3} />
      </p>
      <Lines list={x.content.summary} chips={x.chips} />
      {parts.length > 0 &&
        (whole ? (
          <div className="mt-6 grid gap-6">
            {parts.map((p) => (
              <section key={p.id} className="border-t pt-4">
                <h2 className="mb-3">{p.label}</h2>
                <Items x={x} part={p.id} plan={false} />
              </section>
            ))}
          </div>
        ) : (
          <Tabs defaultValue={parts[0].id} className="mt-6 gap-0">
            <div className="-mx-5 overflow-x-auto border-b px-5">
              <TabsList variant="line" className="group-data-horizontal/tabs:h-11 gap-5 p-0">
                {parts.map((p) => (
                  <TabsTrigger
                    key={p.id}
                    value={p.id}
                    className="h-full flex-none rounded-none px-0 text-muted-foreground group-data-horizontal/tabs:after:bottom-0 group-data-horizontal/tabs:after:h-[3px]"
                  >
                    {p.label}
                    <span className="num text-meta font-normal">{x.content[p.id].length}</span>
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
            {parts.map((p) => (
              <TabsContent key={p.id} value={p.id} className="pt-5">
                <Items x={x} part={p.id} plan />
              </TabsContent>
            ))}
          </Tabs>
        ))}
      <div className="mt-6 flex items-start gap-2.5 border-t pt-4 text-meta text-muted-foreground">
        <Icon name="shield" size={18} className="mt-px" />
        <div className="max-w-[90ch] min-w-0">
          <Checks x={x} />
        </div>
      </div>
    </Card>
  );
}
