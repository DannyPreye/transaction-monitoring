import { pieces } from "@/lib/pieces";
import { RefChip, type Chip } from "./ref-chip";

export type Chips = Record<string, Chip>;
/** A sentence with every transaction it names shown as a link. Ones it rests on but does not name come after it. */
export function Said({
  text,
  refs = [],
  chips,
  most = 6,
}: {
  text: string;
  refs?: string[];
  chips: Chips;
  most?: number;
}) {
  const parts = pieces(text, Object.keys(chips)),
    named = new Set(parts.flatMap((p) => (typeof p === "string" ? [] : [p.ref]))),
    after = refs.filter((r) => chips[r] && !named.has(r)).slice(0, most);
  return (
    <>
      {parts.map((p, i) => (typeof p === "string" ? p : <RefChip key={i} chip={chips[p.ref]} />))}
      {after.map((r) => (
        <span key={r}>
          {" "}
          <RefChip chip={chips[r]} />
        </span>
      ))}
    </>
  );
}
