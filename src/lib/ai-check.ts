import { figuresIn, same, type Figure } from "./figures";
import type { Claim, Insight } from "./insight";

/** What an answer may rest on. Anything outside it was made up. */
export type Known = {
  /** Every transaction that may be named, with the figures that belong to it alone. */ refs: Map<string, Figure[]>;
  /** Totals, limits, days, shares and alert figures. */ general: Figure[];
};
export const merge = (...all: Known[]): Known => ({
  refs: new Map(all.flatMap((k) => [...k.refs])),
  general: all.flatMap((k) => k.general),
});

const NAMED = /\b[A-Z]{2,}[A-Z0-9·-]*\d[A-Z0-9·-]*\b/g;
/** The references written in a sentence, known or not. */
export const refsIn = (text: string, known: Known) => [
  ...new Set([
    ...(text.match(NAMED) ?? []),
    ...[...known.refs.keys()].filter((r) => !/\d/.test(r) && text.includes(r)),
  ]),
];

export type Checked = { claim: Claim; problems: string[]; figures: number };
/**
 * Checks one statement against the records. Each reference must exist. Each figure must be one the app worked out
 * itself, or belong to a transaction the statement cites. A figure that belongs to one other transaction alone gets
 * that reference added. It cannot judge whether a true figure is used in the right sense, so the wording still needs
 * a reader. A paragraph of a report may rest on totals alone, so there a figure will do in place of a reference.
 */
export function checkClaim(said: Claim, known: Known, alsoCited: string[] = [], inReport = false): Checked {
  const named = [...new Set([...said.refs, ...refsIn(said.text, known)])],
    refs = named.filter((r) => known.refs.has(r)),
    problems = named.filter((r) => !known.refs.has(r)).map((r) => `${r} is not in the data.`),
    figures = figuresIn(said.text);
  for (const f of figures) {
    const cited = [...refs, ...alsoCited].flatMap((r) => known.refs.get(r) ?? []);
    if ([...known.general, ...cited].some((k) => same(f, k))) continue;
    // "3 payments", with three of them cited.
    if (f.kind === "number" && (f.low === refs.length || f.low === new Set([...refs, ...alsoCited]).size)) continue;
    const owners = [...known.refs].filter(([, own]) => own.some((k) => same(f, k))).map(([r]) => r);
    if (owners.length === 1) refs.push(owners[0]);
    else if (owners.length)
      problems.push(`${f.said} belongs to ${owners.slice(0, 4).join(", ")}, and none of them is cited.`);
    else problems.push(`${f.said} is not in the data.`);
  }
  if (!refs.length && !alsoCited.length && !(inReport && figures.length))
    problems.push(inReport ? "It rests on no figure and no transaction." : "It cites no transaction.");
  return { claim: { ...said, refs }, problems, figures: figures.length };
}

export type Draft = Omit<Insight, "checks">;
const LISTS = ["summary", "unusual", "risks", "trend", "actions"] as const;
/** Checks a whole summary. Gives back what passed, and every problem in words the writer can act on. */
export function checkInsight(d: Draft, known: Known) {
  const problems: string[] = [],
    removed: string[] = [];
  let [claims, figures, references] = [0, 0, 0];
  const pass = <T extends Claim & { title?: string }>(c: T): T | null => {
    // A title is part of the statement, so its figures are checked with it.
    const whole = c.title ? { text: `${c.title}. ${c.text}`, refs: c.refs } : c,
      done = checkClaim(whole, known);
    if (done.problems.length) {
      problems.push(`“${c.title ?? c.text}”: ${done.problems.join(" ")}`);
      removed.push(whole.text);
      return null;
    }
    [claims, figures, references] = [claims + 1, figures + done.figures, references + done.claim.refs.length];
    return { ...c, refs: done.claim.refs };
  };
  const headline = pass(d.headline),
    lists = Object.fromEntries(
      LISTS.map((k) => [k, (d[k] as Claim[]).map(pass).filter((c) => !!c)]),
    ) as unknown as Omit<Draft, "headline">;
  return { headline, ...lists, checks: { claims, figures, references, removed }, problems };
}
