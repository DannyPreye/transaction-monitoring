/** Everything is shown in West Africa Time, which is one hour ahead of UTC all year. */
const WAT = 60 * 60_000,
  DAY = 24 * WAT;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const WEEK = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const two = (n: number) => String(n).padStart(2, "0");

/** The offset a bank wrote after the time. No zone at all means WAT, because the accounts are in Nigeria. */
function offset(zone: string | undefined): number | null {
  if (!zone) return WAT;
  const z = zone.toUpperCase();
  if (z === "WAT") return WAT;
  if (z === "GMT" || z === "UTC" || z === "Z") return 0;
  const m = /^(?:UTC|GMT)?([+-])(\d{1,2}):?(\d{2})?$/.exec(z);
  return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) * 60_000 : null;
}
const CLOCK = String.raw`(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)? ?(AM|PM)?(?: ?\(?((?:UTC|GMT)?[+-]\d{1,2}:?\d{0,2}|[A-Z]{1,4})\)?)?`,
  AFTER = String.raw`(?:[ ,T]+${CLOCK})?$`,
  /** Each way of writing a day, and where the day, the month and the year are in it. */
  DAYS: { is: RegExp; at: ("d" | "m" | "y")[]; numbers?: boolean }[] = [
    {
      is: new RegExp(String.raw`^(\d{1,2})[-/ .]([A-Za-z]{3,9})[-/ .,]+(\d{4}|\d{2})${AFTER}`, "i"),
      at: ["d", "m", "y"],
    },
    { is: new RegExp(String.raw`^([A-Za-z]{3,9})[-/ .]+(\d{1,2})[-/ ,]+(\d{4})${AFTER}`, "i"), at: ["m", "d", "y"] },
    { is: new RegExp(String.raw`^(\d{4})[-/](\d{1,2})[-/](\d{1,2})${AFTER}`, "i"), at: ["y", "m", "d"] },
    {
      is: new RegExp(String.raw`^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})${AFTER}`, "i"),
      at: ["d", "m", "y"],
      numbers: true,
    },
  ],
  CLOCK_FIRST = new RegExp(String.raw`^(\d{1,2}:\d{2}(?::\d{2})?(?: ?[AP]M)?)[ ,]+(?:on )?(\D*\d.*)$`, "i"),
  WEEKDAY = /^(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?[ ,]+/i;
const monthOf = (said: string) => {
  const m = said.toLowerCase().replace(/^sept$/, "sep"),
    at = MONTHS.findIndex((x) => m.startsWith(x.toLowerCase()));
  return at >= 0 && LONG[at].toLowerCase().startsWith(m) ? at + 1 : null;
};
const NEAR = 3 * DAY;

/** A day that was read, and whether there was a time with it. Without one it is the start of that day. */
export type Told = { at: Date; dayOnly: boolean };
/**
 * Reads the day a bank wrote, and the time when there is one. Numbers alone are day first, as banks here write them,
 * unless only the other way is a real date, or only the other way is close to `near`: when the email was sent.
 * Impossible dates and unknown time zones give nothing back, so the email is held.
 */
export function readTime(said: string, near: Date | null = null): Told | null {
  let t = said
    .replace(/[\s\u00a0\u202f]+/g, " ")
    .trim()
    .replace(WEEKDAY, "")
    .replace(/\b(\d{1,2})(?:st|nd|rd|th)\b/gi, "$1")
    .replace(/\b([ap])\.m\.?/gi, "$1m")
    .replace(/ (?:at|by) /i, " ")
    .replace(/(\d:\d{2}(?::\d{2})?) ?h(?:rs?|ours)?$/i, "$1");
  const first = CLOCK_FIRST.exec(t);
  if (first) t = `${first[2].trim()} ${first[1]}`;
  for (const { is, at, numbers } of DAYS) {
    const m = is.exec(t);
    if (!m) continue;
    const [hh, mm, ss, half, zone] = m.slice(4),
      part = (what: "d" | "m" | "y") => m[at.indexOf(what) + 1],
      y = part("y").length === 2 ? 2000 + Number(part("y")) : Number(part("y")),
      month = /^\d/.test(part("m")) ? Number(part("m")) : monthOf(part("m")),
      make = (d: number, mo: number | null) => {
        let h = Number(hh ?? 0);
        if (half) {
          if (h < 1 || h > 12) return null;
          h = (h % 12) + (half.toUpperCase() === "PM" ? 12 : 0);
        }
        const off = offset(zone),
          s = Number(ss ?? 0);
        if (off === null || !mo || h > 23 || Number(mm ?? 0) > 59 || s > 59 || y < 2000 || y > 2100) return null;
        const utc = Date.UTC(y, mo - 1, d, h, Number(mm ?? 0), s),
          back = new Date(utc);
        return back.getUTCMonth() === mo - 1 && back.getUTCDate() === d ? new Date(utc - off) : null;
      },
      usual = make(Number(part("d")), month),
      swapped = numbers ? make(Number(part("m")), Number(part("d"))) : null,
      close = (d: Date | null) => !!d && !!near && Math.abs(d.getTime() - near.getTime()) <= NEAR,
      found = swapped && (!usual || (!close(usual) && close(swapped))) ? swapped : usual;
    return found && { at: found, dayOnly: hh === undefined };
  }
  return null;
}
/** The same, for where a time is needed. */
export function parseBankTime(said: string, near: Date | null = null): Date | null {
  const t = readTime(said, near);
  return t && !t.dayOnly ? t.at : null;
}
export const onlyADay = (said: string) => readTime(said)?.dayOnly === true;

const shift = (d: Date | string) => new Date(new Date(d).getTime() + WAT);
/** The calendar day in Lagos, such as 2026-12-29. */
export const dayOf = (d: Date | string) => shift(d).toISOString().slice(0, 10);
/** Midnight in Lagos at the start of a day. */
export const startOf = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - WAT);
export const addDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
/** Every day from the first to the last, including quiet ones. */
export function daysBetween(first: string, last: string) {
  const out: string[] = [];
  for (let d = first; d <= last; d = addDays(d, 1)) out.push(d);
  return out;
}

const at = (d: string) => new Date(`${d}T00:00:00Z`);
/** 29 Dec */
export const dayShort = (day: string) => `${at(day).getUTCDate()} ${MONTHS[at(day).getUTCMonth()]}`;
/** 29 Dec 2026 */
export const dayText = (day: string) => `${dayShort(day)} ${at(day).getUTCFullYear()}`;
/** Tuesday 29 December */
export const dayLong = (day: string) =>
  `${WEEK[at(day).getUTCDay()]} ${at(day).getUTCDate()} ${LONG[at(day).getUTCMonth()]}`;
/** 12:30 */
export const clock = (d: Date | string) => `${two(shift(d).getUTCHours())}:${two(shift(d).getUTCMinutes())}`;
/** Midnight sharp stands for a day whose time nobody gave. */
export const timeless = (d: Date | string) => startOf(dayOf(d)).getTime() === new Date(d).getTime();
/** 29 Dec 2026, 12:30 */
export const moment = (d: Date | string) => (timeless(d) ? dayText(dayOf(d)) : `${dayText(dayOf(d))}, ${clock(d)}`);
/** 29 Dec, 12:30 */
export const momentShort = (d: Date | string) =>
  timeless(d) ? dayShort(dayOf(d)) : `${dayShort(dayOf(d))}, ${clock(d)}`;
/** When something happened: a moment, a whole day, or a run of days. */
export function whenShort(from: Date | string, to: Date | string) {
  const [first, last] = [dayOf(from), dayOf(to)];
  if (first !== last) return `${dayShort(first)} to ${dayShort(last)}`;
  return momentShort(from);
}
/** What a date and time box in a form needs: 2026-12-29T12:30 */
export const forInput = (d: Date | string) => shift(d).toISOString().slice(0, 16);

/** "25 minutes", "3 hours", "2 days". */
export function span(from: Date | string, to: Date | string) {
  const min = Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60_000)),
    say = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  if (min < 60) return say(min, "minute");
  if (min < 48 * 60) return say(Math.round(min / 60), "hour");
  return say(Math.round(min / 1440), "day");
}
