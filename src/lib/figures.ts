/** A figure found in a sentence. Rounded ones cover every value that would be rounded to them. */
export type Figure = {
  kind: "money" | "percent" | "day" | "clock" | "number";
  said: string;
  low: number;
  high: number;
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*";
const TIMES: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, bn: 1e9, billion: 1e9 };
const NUM = String.raw`(\d[\d,]*(?:\.\d+)?)`;

const plain = (n: string) => Number(n.replaceAll(",", ""));
/** Everything that would be written this way at this precision: "2.66" covers 2.655 up to 2.665. */
function range(n: string, times = 1, rounded = times > 1 || n.includes(".")): [number, number] {
  const half = rounded ? 0.5 / 10 ** (n.split(".")[1]?.length ?? 0) : 0;
  return [(plain(n) - half) * times, (plain(n) + half) * times];
}
/** A day of the year as one number, so 26 December is 1226. */
const dayNumber = (month: string, day: string) =>
  (MONTHS.indexOf(month.slice(0, 3).toLowerCase()) + 1) * 100 + Number(day);

type Reader = { find: RegExp; read: (m: RegExpExecArray) => Omit<Figure, "said">[] };
const one = (kind: Figure["kind"], n: number) => ({ kind, low: n, high: n });
/** In order: each one takes its text away, so a later one cannot read it a second time. */
const READERS: Reader[] = [
  // 2026-12-26
  { find: /\b\d{4}-(\d{2})-(\d{2})\b/g, read: (m) => [one("day", Number(m[1]) * 100 + Number(m[2]))] },
  // 24 to 26 December, 28 and 30 Dec
  {
    find: new RegExp(
      String.raw`\b(\d{1,2})(?:st|nd|rd|th)?(?: ?[-–] ?| to | and | or | until )(\d{1,2})(?:st|nd|rd|th)? ${MONTH}(?:,? \d{4})?`,
      "gi",
    ),
    read: (m) => [one("day", dayNumber(m[3], m[1])), one("day", dayNumber(m[3], m[2]))],
  },
  // 26 December 2026
  {
    find: new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?(?: of)? ${MONTH}(?:,? \d{4})?`, "gi"),
    read: (m) => [one("day", dayNumber(m[2], m[1]))],
  },
  // December 26, 2026
  {
    find: new RegExp(String.raw`\b${MONTH} (\d{1,2})(?:st|nd|rd|th)?(?:,? \d{4})?\b`, "gi"),
    read: (m) => [one("day", dayNumber(m[1], m[2]))],
  },
  { find: /\b(\d{1,2}):(\d{2})\b/g, read: (m) => [one("clock", Number(m[1]) * 60 + Number(m[2]))] },
  // ₦2,655,000, NGN 2.66m, 5.3 million
  {
    find: new RegExp(String.raw`(?:₦|\bNGN|\bN(?=\d)) ?${NUM}(?: ?(bn|billion|million|m|thousand|k)\b)?`, "gi"),
    read: (m) => {
      const [low, high] = range(m[1], TIMES[m[2]?.toLowerCase()] ?? 1);
      return [{ kind: "money", low: Math.round(low * 100), high: Math.round(high * 100) }];
    },
  },
  {
    find: new RegExp(String.raw`\b${NUM} ?(bn|billion|million|m)\b`, "gi"),
    read: (m) => {
      const [low, high] = range(m[1], TIMES[m[2].toLowerCase()]);
      return [{ kind: "money", low: Math.round(low * 100), high: Math.round(high * 100) }];
    },
  },
  {
    find: new RegExp(String.raw`\b${NUM} ?(?:%|percent\b|per cent\b)`, "gi"),
    read: (m) => {
      const [low, high] = range(m[1], 1, true);
      return [{ kind: "percent", low, high }];
    },
  },
  {
    find: new RegExp(String.raw`(?<![\w.,])${NUM}(?!\w)`, "g"),
    read: (m) => {
      const [low, high] = range(m[1]);
      return [{ kind: "number", low, high }];
    },
  },
];

/** Every figure written in digits. References such as TXN026 are left alone: they are looked up, not compared. */
export function figuresIn(text: string): Figure[] {
  let left = text
    .replace(/[\u00a0\u202f]/g, " ")
    .replace(/\b[A-Z]{2,}[A-Z0-9-]*\d[A-Z0-9-]*\b/g, (r) => " ".repeat(r.length));
  const out: Figure[] = [];
  for (const { find, read } of READERS)
    left = left.replace(find, (...a) => {
      const said = String(a[0]);
      out.push(
        ...read(
          a.slice(
            0,
            a.findIndex((x) => typeof x === "number"),
          ) as unknown as RegExpExecArray,
        ).map((f) => ({ ...f, said: said.trim() })),
      );
      return " ".repeat(said.length);
    });
  return out;
}
/** Room for how computers store fractions. */
const TINY = 1e-9;
/**
 * Whether a figure someone wrote can be one the records hold. A bare "3,400,000" may stand for money, but never the
 * other way round: "₦5" is not borne out by a count of 5.
 */
export function same(said: Figure, known: Figure) {
  const s =
    said.kind === "number" && known.kind === "money"
      ? { kind: "money", low: said.low * 100, high: said.high * 100 }
      : said;
  return s.kind === known.kind && s.low <= known.high + TINY && known.low <= s.high + TINY;
}
