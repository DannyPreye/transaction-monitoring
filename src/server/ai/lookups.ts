import { z } from "zod";
import type { Known } from "@/lib/ai-check";
import { merge } from "@/lib/ai-check";
import { addressFor } from "@/lib/address";
import { CATEGORIES, CATEGORY_NAMES, categoryOf } from "@/lib/category";
import { companyFacts, entryLine, namesFor, oneLine, own, type Names } from "@/lib/facts";
import { figuresIn, same } from "@/lib/figures";
import type { Step } from "@/lib/insight";
import type { Entry } from "@/lib/ledger";
import { count, naira, nairaShort, parseAmount, percent, type Kobo } from "@/lib/money";
import { checkAll, who } from "@/lib/rules";
import { dayOf, dayShort, momentShort, parseBankTime } from "@/lib/time";
import { cashNow, shortName, STATUS } from "@/lib/words";
import type { CompanyBooks } from "../books";
import type { AlertRow } from "../view";
import type { Tool } from "./openrouter";

/** What a look-up gives back: words for the AI, what its answer may rest on, and a line for the person who asked. */
export type Found = { text: string; known: Known; step?: Step };
export type Waiting = { reason: string; why: string | null; account: string | null; sent: Date | null }[];
/** Alerts with what people did about them. */
export type Handled = (AlertRow & { notes: { body: string; by: string | null; at: Date }[] })[];

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  naming = z.string().max(120).nullish(),
  INPUTS = {
    company_overview: z.object({ company: naming }),
    find_transactions: z.object({
      company: naming,
      type: z.enum(["credit", "debit"]).nullish(),
      category: z.enum(CATEGORY_NAMES).nullish(),
      from: day.nullish(),
      to: day.nullish(),
      min_naira: z.number().nonnegative().nullish(),
      max_naira: z.number().nonnegative().nullish(),
      text: z.string().max(100).nullish(),
      order: z.enum(["newest", "oldest", "largest", "smallest"]).nullish(),
      limit: z.number().int().min(1).max(40).nullish(),
    }),
    balance_at: z.object({ company: z.string().max(120), when: z.string().max(40) }),
    work_out: z.object({
      what: z.enum(["difference", "sum", "average", "share"]),
      amounts: z.array(z.string().max(40)).min(2).max(12),
    }),
    risk_alerts: z.object({ company: naming, status: z.enum(["open", "looking", "resolved"]).nullish() }),
    notifications_to_review: z.object({}),
  };
type Name = keyof typeof INPUTS;

const says = (description: string, more: object = {}) => ({ type: ["string", "null"], description, ...more }),
  tool = (name: Name, description: string, properties: Record<string, object>): Tool => ({
    type: "function",
    function: {
      name,
      description,
      parameters: { type: "object", properties, required: [], additionalProperties: false },
    },
  }),
  COMPANY = says("The company's name. Leave it out for every company this person may see.");
export const toolsFor = (lead: boolean): Tool[] => [
  tool(
    "company_overview",
    "Where a company stands: its estimated balance, thresholds, totals, every day's figures, inflows and outflows by category and by counterparty, risk alerts with their reasons, and failed payments. Start here for most questions, and for any that compare companies.",
    { company: COMPANY },
  ),
  tool(
    "find_transactions",
    "Finds transactions, and gives how many there are, their total, average, largest and smallest, and a list. Use it for one counterparty, one category, one stretch of days or one size of payment.",
    {
      company: COMPANY,
      type: says("credit for money received, debit for money paid out", { enum: ["credit", "debit", null] }),
      category: says("What the payments were for", { enum: [...CATEGORY_NAMES, null] }),
      from: says("First day, as YYYY-MM-DD"),
      to: says("Last day, as YYYY-MM-DD"),
      min_naira: { type: ["number", "null"], description: "Smallest amount in naira" },
      max_naira: { type: ["number", "null"], description: "Largest amount in naira" },
      text: says("Part of a name, a description or a reference, such as salary or REF1"),
      order: says("Which come first in the list", { enum: ["newest", "oldest", "largest", "smallest", null] }),
      limit: { type: ["integer", "null"], description: "How many to list, up to 40. 15 if left out." },
    },
  ),
  tool(
    "balance_at",
    "The estimated balance of a company at one moment, with the transactions just before and after it.",
    {
      company: { type: "string", description: "The company's name" },
      when: {
        type: "string",
        description: "Day and time in West Africa Time, as YYYY-MM-DD HH:MM. A day alone means the end of it.",
      },
    },
  ),
  tool(
    "work_out",
    "The app's calculator, for amounts that came from other look-ups. difference: the first less the rest. sum, average: of all. share: the first as a percentage of the second. Always use it in place of your own arithmetic.",
    {
      what: { type: "string", enum: ["difference", "sum", "average", "share"] },
      amounts: {
        type: "array",
        items: { type: "string" },
        description: "Copied exactly from other look-ups, such as ₦2,655,000",
      },
    },
  ),
  tool(
    "risk_alerts",
    "The risk alerts the app raised, with whether each one is open, under review or resolved, and what people wrote about it. Use it for what still needs attention, what was resolved, and what was done.",
    {
      company: COMPANY,
      status: says("open, looking (under review) or resolved. Leave it out for all.", {
        enum: ["open", "looking", "resolved", null],
      }),
    },
  ),
  ...(lead
    ? [
        tool(
          "notifications_to_review",
          "Bank emails the app could not be sure about. A person has to review them, and they count in no figure until then.",
          {},
        ),
      ]
    : []),
];

const nothing = (text: string): Found => ({ text, known: { refs: new Map(), general: figuresIn(text) } });
/** Look-ups for one person. The books it is given are already limited to what they may see, so nothing here can reach further. */
export function lookups(books: CompanyBooks[], waiting: Waiting, alerts: Handled = []) {
  const names: Names = namesFor(books),
    active = books.filter((b) => b.entries.length),
    pick = (said: string | null | undefined) => {
      const q = said?.trim().toLowerCase();
      return q
        ? books.filter((b) => b.name.toLowerCase().includes(q) || q.includes(shortName(b.name).toLowerCase()))
        : books;
    },
    unknown = (said: string) =>
      nothing(
        `This person can see no company called “${oneLine(said, 40)}”. They can see: ${books.map((b) => oneLine(b.name)).join(", ")}.`,
      );
  /** Every figure given out so far. The calculator takes nothing else. */
  let seen: Known = { refs: new Map(), general: [] };

  const run: { [N in Name]: (x: z.output<(typeof INPUTS)[N]>) => Found } = {
    company_overview({ company }) {
      const list = pick(company).filter((b) => b.entries.length);
      if (!list.length)
        return company && !pick(company).length ? unknown(company) : nothing("There are no transactions yet.");
      const all = list.map((b) => companyFacts(b, names, true));
      return {
        text: all.map((x) => x.text).join("\n\n=====\n\n"),
        known: merge(...all.map((x) => x.known)),
        step: {
          say: `Read the figures of ${list.map((b) => shortName(b.name)).join(" and ")}`,
          href: list.length === 1 ? `/companies/${list[0].id}` : "/",
        },
      };
    },
    find_transactions(x) {
      const list = pick(x.company);
      if (!list.length) return unknown(x.company!);
      const kind = x.type ?? null,
        [from, to] = x.from && x.to && x.from > x.to ? [x.to, x.from] : [x.from, x.to],
        q = x.text?.trim().toLowerCase(),
        sorts = CATEGORIES.filter((c) => c.name === x.category && (!kind || c.kind === kind)),
        fits = (e: Entry) =>
          (!kind || e.kind === kind) &&
          (!x.category || sorts.includes(categoryOf(e))) &&
          (!from || dayOf(e.at) >= from) &&
          (!to || dayOf(e.at) <= to) &&
          (!x.min_naira || e.amount >= x.min_naira * 100) &&
          (!x.max_naira || e.amount <= x.max_naira * 100) &&
          (!q || [e.reference, e.about, who(e)].some((t) => t?.toLowerCase().includes(q))),
        hits = list.flatMap((b) => b.entries.filter(fits).map((e) => ({ e, b }))),
        by = {
          newest: (a: Entry, b: Entry) => b.at.getTime() - a.at.getTime(),
          oldest: (a: Entry, b: Entry) => a.at.getTime() - b.at.getTime(),
          largest: (a: Entry, b: Entry) => b.amount - a.amount,
          smallest: (a: Entry, b: Entry) => a.amount - b.amount,
        }[x.order ?? "newest"],
        shown = hits.sort((a, b) => by(a.e, b.e)).slice(0, x.limit ?? 15),
        sums = (["credit", "debit"] as const).flatMap((k) => {
          const amounts = hits.filter((h) => h.e.kind === k).map((h) => h.e.amount),
            total = amounts.reduce((a, n) => a + n, 0);
          return amounts.length
            ? [
                `${k === "credit" ? "Inflows" : "Outflows"}: ${count(amounts.length, "payment")}, total ${naira(total)}, average ${naira(Math.round(total / amounts.length))}, largest ${naira(Math.max(...amounts))}, smallest ${naira(Math.min(...amounts))}`,
              ]
            : [];
        }),
        head = `${count(hits.length, "transaction")} found.\n${sums.join("\n")}`,
        one = list.length === 1 && books.length > 1 ? list[0] : null,
        what = [
          one && `of ${shortName(one.name)}`,
          x.category && `in “${x.category}”`,
          q && `with “${x.text!.trim()}”`,
          x.min_naira && `from ${nairaShort(x.min_naira * 100)}`,
          x.max_naira && `up to ${nairaShort(x.max_naira * 100)}`,
          from && to
            ? from === to
              ? `on ${dayShort(from)}`
              : `from ${dayShort(from)} to ${dayShort(to)}`
            : from
              ? `since ${dayShort(from)}`
              : to && `until ${dayShort(to)}`,
        ];
      return {
        text: hits.length
          ? `${head}\n${shown.length < hits.length ? `${shown.length} of them, ${x.order ?? "newest"} first` : "All of them"}: reference | when | credit or debit | description | estimated balance after it${list.length > 1 ? " | company" : ""}\n${shown.map(({ e, b }) => `${entryLine(e, names)}${list.length > 1 ? ` | ${oneLine(b.name)}` : ""}`).join("\n")}`
          : `No transaction fits that. All ${list.reduce((a, b) => a + b.entries.length, 0).toLocaleString("en-US")} recorded transactions of ${list.map((b) => oneLine(b.name)).join(" and ")} were searched. If the name or word could be written in another way, try that, or fewer conditions.`,
        known: {
          refs: own(hits.map(({ e }) => [names.nameOf(e.id), entryLine(e, names)])).refs,
          general: figuresIn(head),
        },
        step: {
          say: `Looked at ${[count(hits.length, kind ?? "transaction"), ...what.filter(Boolean)].join(" ")}`,
          // The register cannot narrow by a range of amounts, so then the link shows a little more.
          href: addressFor({
            company: one?.id,
            type: kind,
            category: sorts.length === 1 ? sorts[0].id : null,
            from,
            to,
            q: x.text?.trim() ?? "",
          }),
        },
      };
    },
    balance_at({ company, when }) {
      const [b] = pick(company).filter((c) => c.entries.length);
      if (!b) return unknown(company);
      const at = parseBankTime(/\d:\d/.test(when) ? when : `${when.trim()} 23:59`);
      if (!at) return nothing(`“${oneLine(when, 40)}” is not a day and time written as YYYY-MM-DD HH:MM.`);
      const i = b.entries.findLastIndex((e) => e.at <= at),
        near = b.entries.slice(Math.max(0, i - 3), i + 4),
        head = `Estimated balance of ${oneLine(b.name)} at ${momentShort(at)}: ${naira(i < 0 ? b.opening : b.entries[i].total)}. ${b.limits.floor ? `The minimum is ${naira(b.limits.floor)}.` : "No minimum is set."}`;
      return {
        text: `${head}\nAround then:\n${near.map((e) => entryLine(e, names)).join("\n")}`,
        known: { refs: own(near.map((e) => [names.nameOf(e.id), entryLine(e, names)])).refs, general: figuresIn(head) },
        step: {
          say: `Read the estimated balance of ${shortName(b.name)} at ${momentShort(at)}`,
          href: addressFor({ company: b.id, from: dayOf(at), to: dayOf(at) }),
        },
      };
    },
    work_out({ what, amounts }) {
      const read = amounts.map((a) => ({ a: a.trim(), n: parseAmount(a.replace(/^[-−+]/, "")) })),
        given = [...seen.general, ...[...seen.refs.values()].flat()],
        odd = read.find(({ a, n }) => !n.ok || !figuresIn(a).some((f) => given.some((g) => same(f, g))));
      if (odd)
        return nothing(`${oneLine(odd.a, 40)} did not come from a look-up. Use amounts copied exactly from one.`);
      const list = read.map(({ n }) => (n.ok ? n.kobo : 0)),
        total = list.reduce((a, n) => a + n, 0),
        least = list.slice(1).reduce((a, n) => a - n, list[0]),
        said: Record<typeof what, () => string> = {
          sum: () => naira(total),
          average: () => naira(Math.round(total / list.length) as Kobo),
          difference: () => naira(least),
          share: () => percent((100 * list[0]) / list[1]),
        },
        text = `${what} of ${read.map((r) => r.a).join(", ")}: ${said[what]()}`;
      return { ...nothing(text), step: { say: `Worked out a ${what}: ${said[what]()}` } };
    },
    risk_alerts({ company, status }) {
      const list = pick(company);
      if (!list.length) return unknown(company!);
      const theirs = alerts.filter((a) => list.some((b) => b.id === a.companyId)),
        hits = theirs.filter((a) => !status || a.status === status),
        ids = new Map(list.flatMap((b) => checkAll(b).map((a) => [`${b.id} ${a.key}`, a.ids]))),
        behind = (a: AlertRow) => ids.get(`${a.companyId} ${a.key}`) ?? [],
        shown = hits.slice(0, 40),
        head = `${count(theirs.length, "risk alert")}: ${Object.entries(STATUS)
          .map(([s, label]) => `${theirs.filter((a) => a.status === s).length} ${label.toLowerCase()}`)
          .join(", ")}.`,
        text = [
          head,
          ...(shown.length < hits.length ? [`The newest ${shown.length} of ${hits.length}:`] : []),
          ...shown.map((a) => {
            const refs = behind(a).map(names.nameOf);
            return [
              `- [${a.severity}, ${STATUS[a.status].toLowerCase()}] ${oneLine(list.find((b) => b.id === a.companyId)!.name)}, ${momentShort(a.startedAt)}: ${oneLine(a.title)}. ${oneLine(a.why, 300)}${refs.length ? ` Transactions: ${refs.slice(0, 6).join(", ")}${refs.length > 6 ? ` and ${refs.length - 6} more` : ""}` : ""}`,
              ...a.notes
                .slice(0, 3)
                .map(
                  (n) =>
                    `  Noted on ${momentShort(n.at)}${n.by ? ` by ${oneLine(n.by, 40)}` : ""}: “${oneLine(n.body, 200)}”`,
                ),
            ].join("\n");
          }),
        ].join("\n"),
        cited = new Set(shown.flatMap(behind));
      return {
        text,
        known: {
          refs: own(
            list.flatMap((b) =>
              b.entries
                .filter((e) => cited.has(e.id))
                .map((e): [string, string] => [names.nameOf(e.id), entryLine(e, names)]),
            ),
          ).refs,
          general: figuresIn(text),
        },
        step: {
          say: `Read ${count(hits.length, `${status ? `${STATUS[status].toLowerCase()} ` : ""}risk alert`)}${list.length === 1 && books.length > 1 ? ` of ${shortName(list[0].name)}` : ""}`,
          href: "/alerts",
        },
      };
    },
    notifications_to_review() {
      const lines = waiting.map(
        (w) =>
          `${w.sent ? momentShort(w.sent) : "no date"} | ${w.account ?? "account not clear"} | ${oneLine(w.why ?? w.reason, 160)}`,
      );
      return {
        ...nothing(
          lines.length
            ? `${count(lines.length, "notification")} to review:\n${lines.join("\n")}`
            : "There are no notifications to review.",
        ),
        step: { say: `Checked the notifications to review: ${lines.length}`, href: "/held" },
      };
    },
  };

  return {
    names,
    active,
    seen: () => seen,
    /** Figures from an earlier answer in the same conversation, which was checked at the time. */
    remember: (k: Known) => void (seen = merge(seen, k)),
    call(name: string, args: string): Found {
      if (!(name in INPUTS) || (name === "notifications_to_review" && !waiting))
        return nothing(`There is no look-up called ${oneLine(name, 40)}.`);
      let raw: unknown;
      try {
        raw = JSON.parse(args || "{}");
      } catch {
        return nothing("Those details could not be read. Send them as JSON.");
      }
      const input = INPUTS[name as Name].safeParse(raw);
      if (!input.success)
        return nothing(
          `Check the details: ${input.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
        );
      const found = (run[name as Name] as (x: unknown) => Found)(input.data);
      seen = merge(seen, found.known);
      return found;
    },
  };
}
export type Lookups = ReturnType<typeof lookups>;
/** For the first line of a conversation: who can be asked about, and up to when. */
export const scopeLine = (books: CompanyBooks[]) =>
  books
    .map((b) => {
      const last = b.entries.at(-1);
      return `- ${oneLine(b.name)}: ${last ? `transactions from ${dayShort(b.days[0].day)} to ${momentShort(last.at)}, estimated balance now ${naira(cashNow(b))}` : "no transactions yet"}`;
    })
    .join("\n");
