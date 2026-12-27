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

/** The offset a bank wrote after the time. No zone at all means WAT, because both banks are in Nigeria. */
function offset(zone: string | undefined): number | null {
  if (!zone) return WAT;
  const z = zone.toUpperCase();
  if (z === "WAT") return WAT;
  if (z === "GMT" || z === "UTC" || z === "Z") return 0;
  const m = /^(?:UTC|GMT)?([+-])(\d{1,2}):?(\d{2})?$/.exec(z);
  return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) * 60_000 : null;
}
const CLOCK = String.raw`[ ,T]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)? ?(AM|PM)?(?: ?\(?((?:UTC|GMT)?[+-]\d{1,2}:?\d{0,2}|[A-Z]{1,4})\)?)?$`;
const NAMED = new RegExp(String.raw`^(\d{1,2})[-/ .]([A-Za-z]{3,9})[-/ .,]+(\d{4})${CLOCK}`, "i"),
  DAY_FIRST = new RegExp(String.raw`^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})${CLOCK}`, "i"),
  YEAR_FIRST = new RegExp(String.raw`^(\d{4})-(\d{2})-(\d{2})${CLOCK}`, "i");

/**
 * Reads the date and time a bank wrote. Numbers alone are day first, as both banks write them.
 * Impossible dates, a missing time and unknown time zones give nothing back, so the email is held.
 */
export function parseBankTime(said: string): Date | null {
  const t = said.replace(/[\s\u00a0\u202f]+/g, " ").trim();
  let y: number, mo: number, d: number, rest: string[];
  const named = NAMED.exec(t),
    plain = named ? null : DAY_FIRST.exec(t),
    iso = named || plain ? null : YEAR_FIRST.exec(t);
  if (named) {
    mo = MONTHS.findIndex((m) => named[2].toLowerCase().startsWith(m.toLowerCase()));
    if (mo < 0 || !LONG[mo].toLowerCase().startsWith(named[2].toLowerCase().replace(/^sept$/, "sep"))) return null;
    [d, y, rest] = [Number(named[1]), Number(named[3]), named.slice(4)];
  } else if (plain) [d, mo, y, rest] = [Number(plain[1]), Number(plain[2]) - 1, Number(plain[3]), plain.slice(4)];
  else if (iso) [y, mo, d, rest] = [Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]), iso.slice(4)];
  else return null;
  const [hh, mm, ss, half, zone] = rest;
  let h = Number(hh);
  if (half) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (half.toUpperCase() === "PM" ? 12 : 0);
  }
  const off = offset(zone),
    s = Number(ss ?? 0),
    utc = Date.UTC(y, mo, d, h, Number(mm), s),
    back = new Date(utc);
  const real =
    back.getUTCFullYear() === y && back.getUTCMonth() === mo && back.getUTCDate() === d && h < 24 && Number(mm) < 60;
  return off === null || !real || s > 59 || y < 2000 || y > 2100 ? null : new Date(utc - off);
}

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
/** 29 Dec 2026, 12:30 */
export const moment = (d: Date | string) => `${dayText(dayOf(d))}, ${clock(d)}`;
/** 29 Dec, 12:30 */
export const momentShort = (d: Date | string) => `${dayShort(dayOf(d))}, ${clock(d)}`;
/** When something happened: a moment, a whole day, or a run of days. */
export function whenShort(from: Date | string, to: Date | string) {
  const [first, last] = [dayOf(from), dayOf(to)];
  if (first !== last) return `${dayShort(first)} to ${dayShort(last)}`;
  return startOf(first).getTime() === new Date(from).getTime() ? dayShort(first) : momentShort(from);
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
