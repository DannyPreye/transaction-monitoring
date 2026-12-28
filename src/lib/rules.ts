import { purposeOf, roleIn } from "./banks/read";
import { byDay, lastDays, totals, type Day, type Entry } from "./ledger";
import type { Limits } from "./limits";
import { count, naira, percent, type Kobo } from "./money";
import { addDays, dayOf, dayShort, momentShort, span, startOf } from "./time";

export type Severity = "watch" | "high" | "critical";
/** The figures behind an alert, ready to show: a name and a value each. */
export type AlertFacts = { label: string; value: string }[];
export type Raised = {
  /** The same event always gets the same key. */ key: string;
  severity: Severity;
  title: string;
  why: string;
  facts: AlertFacts;
  from: Date;
  to: Date;
  ongoing: boolean;
  /** The transactions it is about. */ ids: string[];
};
export type Refused = {
  id: string;
  reference: string;
  accountId: string;
  amount: Kobo;
  at: Date;
  about: string | null;
  party: string | null;
  why: string;
};
/** Everything a rule may look at for one company. */
export type Books = {
  opening: Kobo;
  openedOn: string;
  entries: Entry[];
  days: Day[];
  refused: Refused[];
  limits: Limits;
};
export type Rule = {
  id: string;
  name: string;
  /** What it looks for, in one sentence, with this company's own limits in it. */
  about: (l: Limits) => string;
  /** One line for several of these at once. */
  many: (n: number) => string;
  check: (b: Books) => Raised[];
};

export const who = (e: Pick<Entry, "party" | "about">) => e.party ?? purposeOf(e.about) ?? "no name given";
/** The same, for putting payments together. "XYZ SUPPLIERS" and "XYZ Suppliers" are one. */
export const sameWho = (e: Pick<Entry, "party" | "about">) => who(e).toLowerCase();
/** Words that say how money moved, and not who it went to or what it was for. */
const HOW =
  /^(?:(?:nip|neft|rtgs|ussd|pos|web|mobile|bank|funds?|inward|outward|instant|interbank|online|electronic)\s+)*(?:transfers?|trf|payments?|debits?|credits?|withdrawals?|deposits?|nip|neft|rtgs|ussd|pos|web)$/i;
/** Payments put together by counterparty or purpose. Those with neither are left out: they need not be the same one. */
const byPartner = (list: Entry[]) =>
  [...Map.groupBy(list, sameWho).values()].filter(([e]) => {
    const name = e.party ?? purposeOf(e.about);
    return name !== null && !HOW.test(name);
  });
/** The other side of a payment as the bank gave it: by name, by role such as "Fuel supplier", or not at all. */
export function counterpartyOf(e: Pick<Entry, "party" | "about">) {
  if (e.party) return { name: e.party, named: true };
  const role = roleIn(e.about);
  return role ? { name: role, named: false } : null;
}
export const typeName = (kind: Entry["kind"]) => (kind === "credit" ? "Credit" : "Debit");
const balanceBefore = (b: Books, at: Date) => b.entries.findLast((e) => e.at <= at)?.total ?? b.opening;
const sum = (list: { amount: Kobo }[]) => list.reduce((a, e) => a + e.amount, 0);
const inDays = (b: Books, first: string, last: string) =>
  b.entries.filter((e) => dayOf(e.at) >= first && dayOf(e.at) <= last);
const endOf = (day: string) => new Date(startOf(addDays(day, 1)).getTime() - 1);

const lowBalance: Rule = {
  id: "low-balance",
  name: "Low liquidity",
  about: (l) =>
    l.floor
      ? `The estimated balance falls below the minimum liquidity threshold of ${naira(l.floor)}.`
      : "The estimated balance falls below zero.",
  many: (n) => `The estimated balance fell below the minimum ${n} times`,
  check(b) {
    const { floor } = b.limits,
      dips: Entry[][] = [];
    let open: Entry[] | null = null;
    const back = new Map<Entry[], Entry>();
    for (const e of b.entries) {
      if (e.total < floor) {
        if (!open) dips.push((open = []));
        open.push(e);
      } else if (open) {
        back.set(open, e);
        open = null;
      }
    }
    return dips.map((dip) => {
      const [first] = dip,
        end = back.get(dip),
        lowest = dip.reduce((a, e) => (e.total < a.total ? e : a)),
        until = end?.at ?? b.entries.at(-1)!.at;
      return {
        key: `low:${first.accountId}:${first.reference}`,
        severity: !end ? "critical" : lowest.total * 2 < floor ? "high" : "watch",
        title: `The estimated balance fell to ${naira(lowest.total)}`,
        why: end
          ? `After ${first.reference}, the estimated balance was ${naira(first.total)}, below the ${naira(floor)} minimum. It stayed below for ${span(first.at, until)}, until ${end.reference} came in.`
          : `After ${first.reference}, the estimated balance was ${naira(first.total)}, below the ${naira(floor)} minimum. It is still below it.`,
        facts: [
          { label: "Lowest balance", value: naira(lowest.total) },
          { label: "Below the minimum by", value: naira(floor - lowest.total) },
          { label: "Time below", value: end ? span(first.at, until) : `${span(first.at, until)} so far` },
          { label: "Transactions while below", value: String(dip.length) },
        ],
        from: first.at,
        to: until,
        ongoing: !end,
        ids: dip.map((e) => e.id),
      };
    });
  },
};

/** A payment out over the company's own threshold. With no threshold set, nothing is. */
export const isLarge = (e: Pick<Entry, "kind" | "amount">, l: Pick<Limits, "large">) =>
  e.kind === "debit" && l.large > 0 && e.amount > l.large;
const largePayment: Rule = {
  id: "large-payment",
  name: "Large outgoing transfer",
  about: (l) =>
    l.large
      ? `One outgoing transfer is over the threshold of ${naira(l.large)}.`
      : "No threshold is set, so this raises nothing.",
  many: (n) => `${n} unusually large outgoing transfers`,
  check: (b) =>
    b.entries
      .filter((e) => isLarge(e, b.limits))
      .map((e) => {
        const before = e.total + e.amount,
          under = e.total < b.limits.floor;
        return {
          key: `large:${e.accountId}:${e.reference}`,
          severity: under ? "high" : "watch",
          title: `${naira(e.amount)} sent in one transfer`,
          why: `${e.reference} (${who(e)}) is over the ${naira(b.limits.large)} threshold for one outgoing transfer. It used ${percent((100 * e.amount) / before, 0)} of the balance the company had${under ? ", and took it below its minimum" : ""}.`,
          facts: [
            { label: "Balance before", value: naira(before) },
            { label: "Balance after", value: naira(e.total) },
            { label: "Over the threshold by", value: naira(e.amount - b.limits.large) },
          ],
          from: e.at,
          to: e.at,
          ongoing: false,
          ids: [e.id],
        };
      }),
};

const refusedPayment: Rule = {
  id: "failed-payment",
  name: "Failed payment",
  about: () => "The bank says a payment failed, for example because there is not enough money.",
  many: (n) => `${n} payments failed`,
  check: (b) =>
    b.refused.map((f) => {
      const before = balanceBefore(b, f.at),
        short = f.amount - before;
      return {
        key: `failed:${f.accountId}:${f.reference}`,
        severity: "critical",
        title: `A ${naira(f.amount)} payment failed`,
        why: `${f.reference} did not go through: ${f.why.charAt(0).toLowerCase()}${f.why.slice(1)}. The company had about ${naira(before)}${short > 0 ? `, which is ${naira(short)} less than it tried to pay` : ""}. No money moved.`,
        facts: [
          { label: "Tried to pay", value: naira(f.amount) },
          { label: "Estimated balance then", value: naira(before) },
          ...(short > 0 ? [{ label: "Short by", value: naira(short) }] : []),
        ],
        from: f.at,
        to: f.at,
        ongoing: false,
        ids: [],
      };
    }),
};

/** Each payment in that is followed at once by nearly the same amount going out. */
export function passThrough(b: Pick<Books, "entries" | "limits">) {
  const { passShare, passMinutes } = b.limits,
    pairs: { into: Entry; out: Entry }[] = [];
  for (const list of Map.groupBy(b.entries, (e) => e.accountId).values())
    for (let i = 0; i < list.length - 1; i++) {
      const into = list[i],
        out = list[i + 1];
      if (
        into.kind === "credit" &&
        out.kind === "debit" &&
        out.amount <= into.amount &&
        out.amount * 100 >= into.amount * passShare &&
        out.at.getTime() - into.at.getTime() <= passMinutes * 60_000
      )
        pairs.push({ into, out });
    }
  return pairs.sort((x, y) => x.into.at.getTime() - y.into.at.getTime());
}
const straightOut: Rule = {
  id: "pass-through",
  name: "Pass-through payments",
  about: (l) =>
    `At least ${percent(l.passShare)} of a payment in leaves again within ${count(l.passMinutes, "minute")}, ${count(l.passTimes, "time")} or more.`,
  many: (n) => `Money was passed straight through, ${n} times over`,
  check(b) {
    const pairs = passThrough(b);
    if (pairs.length < b.limits.passTimes) return [];
    const into = sum(pairs.map((p) => p.into)),
      out = sum(pairs.map((p) => p.out)),
      [first, last] = [pairs[0].into.at, pairs.at(-1)!.out.at],
      meanwhile = totals(b.entries.filter((e) => e.at >= first && e.at <= last));
    return [
      {
        key: "pass-through",
        severity: "high",
        title: `${count(pairs.length, "payment")} received and sent straight out again`,
        // Money that came in and stayed is not in these amounts, so the sentence must not read as if it were.
        why: `${count(pairs.length, "payment")} in, worth ${naira(into)} in all, were each followed within ${count(b.limits.passMinutes, "minute")} by a payment out of at least ${percent(b.limits.passShare)} of the amount, worth ${naira(out)} in all. This went on from ${momentShort(first)} to ${momentShort(last)}, and was ${percent((100 * into) / meanwhile.moneyIn, 0)} of all the money that came in over that time.`,
        facts: [
          { label: "Received", value: naira(into) },
          { label: "Sent straight out", value: naira(out) },
          { label: "Stayed", value: naira(into - out) },
          { label: "Pairs of payments", value: String(pairs.length) },
        ],
        from: first,
        to: last,
        ongoing: false,
        ids: pairs.flatMap((p) => [p.into.id, p.out.id]),
      },
    ];
  },
};

const BEFORE = 5;
/** Days that are far above the average of the five days before them. Days next to each other become one alert. */
function jumps(b: Books, value: (d: Day) => number) {
  const runs: { day: Day; times: number }[][] = [];
  b.days.forEach((day, i) => {
    if (i < BEFORE) return;
    const usual = b.days.slice(i - BEFORE, i).reduce((a, d) => a + value(d), 0) / BEFORE,
      times = usual > 0 ? value(day) / usual : 0;
    if (times <= b.limits.jumpTimes) return;
    if (runs.at(-1)?.at(-1)?.day.day === addDays(day.day, -1)) runs.at(-1)!.push({ day, times });
    else runs.push([{ day, times }]);
  });
  return runs;
}
const dates = (first: string, last: string) =>
  first === last ? dayShort(first) : `${dayShort(first)} to ${dayShort(last)}`;
const outflowJump: Rule = {
  id: "outflow-jump",
  name: "Sudden increase in outgoing payments",
  about: (l) => `A day's outflows are over ${l.jumpTimes} times the average of the five days before.`,
  many: (n) => `Outflows jumped ${n} times`,
  check: (b) =>
    jumps(b, (d) => d.moneyOut).map((run) => {
      const [first, last] = [run[0].day.day, run.at(-1)!.day.day],
        most = run.reduce((a, r) => (r.times > a.times ? r : a)),
        list = inDays(b, first, last).filter((e) => e.kind === "debit");
      return {
        key: `outflow-jump:${first}`,
        severity: most.times >= 3 ? "high" : "watch",
        title: `Outflows jumped to ${most.times.toFixed(1)} times their usual level`,
        why: `${naira(most.day.moneyOut)} went out on ${dayShort(most.day.day)}. The five days before averaged ${naira(Math.round(most.day.moneyOut / most.times))} a day.${run.length > 1 ? ` It stayed high for ${count(run.length, "day")}.` : ""}`,
        facts: run.map((r) => ({
          label: dayShort(r.day.day),
          value: `${naira(r.day.moneyOut)}, ${r.times.toFixed(1)} times the usual`,
        })),
        from: startOf(first),
        to: endOf(last),
        ongoing: false,
        ids: list.map((e) => e.id),
      };
    }),
};
const activityJump: Rule = {
  id: "activity-jump",
  name: "Unusual transaction frequency",
  about: (l) => `A day has over ${l.jumpTimes} times as many transactions as the average of the five days before.`,
  many: (n) => `${n} unusually busy spells`,
  check: (b) =>
    jumps(b, (d) => d.count).map((run) => {
      const [first, last] = [run[0].day.day, run.at(-1)!.day.day],
        most = run.reduce((a, r) => (r.times > a.times ? r : a));
      return {
        key: `activity-jump:${first}`,
        severity: "watch",
        title: `${most.day.count} transactions in one day`,
        why: `On ${dayShort(most.day.day)} there were ${most.day.count} transactions. The five days before averaged ${(most.day.count / most.times).toFixed(1)} a day, so this is ${most.times.toFixed(1)} times the usual.`,
        facts: run.map((r) => ({
          label: dayShort(r.day.day),
          value: `${count(r.day.count, "transaction")}, ${r.times.toFixed(1)} times the usual`,
        })),
        from: startOf(first),
        to: endOf(last),
        ongoing: false,
        ids: inDays(b, first, last).map((e) => e.id),
      };
    }),
};

/** The newest day is still going, so rules about days being too low or too quiet wait until it is over. */
const finished = (b: Books) => b.days.slice(0, -1);

const drain: Rule = {
  id: "drain",
  name: "Persistent negative net cash flow",
  about: (l) => `Outflows are higher than inflows for ${count(l.drainDays, "day")} in a row or more.`,
  many: (n) => `Net cash flow stayed negative, ${n} separate times`,
  check(b) {
    const runs: Day[][] = [];
    let run: Day[] = [];
    for (const d of finished(b)) {
      if (d.net < 0) run.push(d);
      else run = [];
      if (run.length === b.limits.drainDays) runs.push(run);
    }
    return runs.map((r) => {
      const [first, last] = [r[0], r.at(-1)!],
        net = r.reduce((a, d) => a + d.net, 0),
        open = first.close - first.net;
      return {
        key: `drain:${first.day}`,
        severity: r.length >= 5 ? "high" : "watch",
        title: `Net cash flow was negative ${count(r.length, "day")} in a row`,
        why: `From ${dates(first.day, last.day)}, outflows were ${naira(-net)} higher than inflows. The estimated balance went from ${naira(open)} to ${naira(last.close)}.`,
        facts: r.map((d) => ({ label: dayShort(d.day), value: naira(d.net) })),
        from: startOf(first.day),
        to: endOf(last.day),
        ongoing: last === finished(b).at(-1),
        ids: inDays(b, first.day, last.day).map((e) => e.id),
      };
    });
  },
};

const incomeFall: Rule = {
  id: "income-fall",
  name: "Significant drop in incoming cash flow",
  about: (l) => `Inflows over three days are more than ${percent(l.incomeDrop)} lower than over the three days before.`,
  many: (n) => `Inflows fell ${n} times`,
  check(b) {
    const days = finished(b),
      runs: { end: number; now: Kobo; before: Kobo }[][] = [],
      into = (list: Day[]) => list.reduce((a, d) => a + d.moneyIn, 0);
    for (let end = 6; end <= days.length; end++) {
      const now = into(days.slice(end - 3, end)),
        before = into(days.slice(end - 6, end - 3));
      if (now * 100 >= before * (100 - b.limits.incomeDrop)) continue;
      if (runs.at(-1)?.at(-1)?.end === end - 1) runs.at(-1)!.push({ end, now, before });
      else runs.push([{ end, now, before }]);
    }
    return runs.map((run) => {
      const last = run.at(-1)!,
        worst = run.reduce((a, r) => (r.now / r.before < a.now / a.before ? r : a)),
        [first, until] = [days[worst.end - 3].day, days[worst.end - 1].day],
        fall = 100 - (100 * worst.now) / worst.before;
      return {
        key: `income-fall:${days[run[0].end - 3].day}`,
        severity: "high",
        title: `Inflows fell by ${percent(fall, 0)}`,
        why: `${naira(worst.now)} came in from ${dates(first, until)}. The three days before brought in ${naira(worst.before)}.`,
        facts: [
          {
            label: `${dayShort(days[worst.end - 6].day)} to ${dayShort(days[worst.end - 4].day)}`,
            value: naira(worst.before),
          },
          { label: dates(first, until), value: naira(worst.now) },
        ],
        from: startOf(first),
        to: endOf(until),
        ongoing: last.end === days.length,
        ids: inDays(b, first, until)
          .filter((e) => e.kind === "credit")
          .map((e) => e.id),
      };
    });
  },
};

const WINDOW = 30;
const onePayee: Rule = {
  id: "one-payee",
  name: "Concentration of payments",
  about: (l) =>
    `Over ${percent(l.payeeShare)} of outflows in ${WINDOW} days go to one counterparty or purpose, in three payments or more.`,
  many: (n) => `${n} counterparties or purposes take a large share of outflows`,
  check(b) {
    const out = lastDays(b.entries, WINDOW).filter((e) => e.kind === "debit"),
      all = sum(out);
    return byPartner(out)
      .filter((list) => list.length >= 3 && sum(list) * 100 > all * b.limits.payeeShare)
      .sort((x, y) => sum(y) - sum(x))
      .map((list) => {
        const name = who(list[0]),
          named = list.some((e) => e.party),
          share = (100 * sum(list)) / all;
        return {
          key: `one-payee:${sameWho(list[0])}`,
          severity: share > 2 * b.limits.payeeShare ? "high" : "watch",
          title: `${percent(share)} of outflows went ${named ? `to ${name}` : `on “${name}”`}`,
          why: `${count(list.length, "payment")} came to ${naira(sum(list))} out of ${naira(all)} paid out in the last ${WINDOW} days.${named ? "" : " The bank's emails give a purpose, not the name of who was paid."}`,
          facts: [
            { label: "Paid", value: naira(sum(list)) },
            { label: "Payments", value: String(list.length) },
            { label: "Largest", value: naira(Math.max(...list.map((e) => e.amount))) },
          ],
          from: list[0].at,
          to: list.at(-1)!.at,
          ongoing: true,
          ids: list.map((e) => e.id),
        };
      });
  },
};

const EARLIER = 3;
/** Amounts too small for this company to matter. */
const small = (l: Limits) => Math.ceil(l.large / 10);
const unlikeBefore: Rule = {
  id: "unlike-before",
  name: "Deviation from historical behaviour",
  about: (l) =>
    `One payment is over ${l.unlikeTimes} times the largest earlier one with the same counterparty or purpose, after ${EARLIER} or more.${l.large ? ` Amounts under ${naira(small(l))} are left out.` : ""}`,
  many: (n) => `${n} payments were far above the earlier ones with the same counterparty or purpose`,
  check: (b) =>
    (["credit", "debit"] as const)
      .flatMap((kind) => byPartner(b.entries.filter((e) => e.kind === kind)))
      .flatMap((list) => {
        let [most, all] = [list[0], 0];
        return list.flatMap((e, i): Raised[] => {
          const [top, before] = [most, all];
          if (e.amount > most.amount) most = e;
          all += e.amount;
          if (i < EARLIER || e.amount <= top.amount * b.limits.unlikeTimes || e.amount < small(b.limits)) return [];
          const times = `${(e.amount / top.amount).toFixed(1)} times`,
            other = e.party ? `${e.kind === "debit" ? "to" : "from"} ${e.party}` : `for “${who(e)}”`;
          return [
            {
              key: `unlike:${e.accountId}:${e.reference}`,
              severity: "watch",
              title: `${naira(e.amount)} ${other} is ${times} the most before`,
              why: `The ${i} earlier payments ${other} averaged ${naira(Math.round(before / i))}, and none was over ${naira(top.amount)}. ${e.reference} is ${times} that.`,
              facts: [
                { label: "This payment", value: naira(e.amount) },
                { label: "Largest before", value: naira(top.amount) },
                { label: "Average before", value: naira(Math.round(before / i)) },
                { label: "Payments before", value: String(i) },
              ],
              from: e.at,
              to: e.at,
              ongoing: false,
              ids: [top.id, e.id],
            },
          ];
        });
      }),
};

const bankGap: Rule = {
  id: "bank-gap",
  name: "Estimated and bank-reported balances differ",
  about: () => "A balance reported by the bank differs from the estimated one, so a notification may be missing.",
  many: (n) => `The bank-reported balance differs from the estimated one in ${n} places`,
  check(b) {
    const out: Raised[] = [];
    for (const [accountId, list] of Map.groupBy(b.entries, (e) => e.accountId)) {
      const given = list.filter((e) => e.reported !== null);
      let run: Entry[] = [];
      given.forEach((e, i) => {
        if (e.reported !== e.estimate) run.push(e);
        const over = e.reported === e.estimate,
          last = i === given.length - 1;
        if (!run.length || (!over && !last)) return;
        const first = run[0],
          gap = first.reported! - first.estimate,
          before = given[given.indexOf(first) - 1];
        out.push({
          key: `bank-gap:${accountId}:${first.reference}`,
          severity: over ? "watch" : "high",
          title: `The bank reports ${naira(Math.abs(gap))} ${gap > 0 ? "more" : "less"} than estimated`,
          why: `With ${first.reference}, the bank reported ${naira(first.reported!)} and the estimated balance was ${naira(first.estimate)}. ${before ? `They last agreed at ${before.reference}, so a notification between the two may be missing` : "They have not agreed yet, so the opening balance may be wrong"}.${over ? ` They agree again from ${e.reference}.` : ""}`,
          facts: [
            { label: "Bank-reported balance", value: naira(first.reported!) },
            { label: "Estimated balance", value: naira(first.estimate) },
            { label: "Difference", value: naira(gap) },
          ],
          from: first.at,
          to: run.at(-1)!.at,
          ongoing: !over,
          ids: run.map((x) => x.id),
        });
        run = [];
      });
    }
    return out;
  },
};

/** Every alert the app can raise. To add one, write a rule like those above and put it in this list. */
export const RULES: Rule[] = [
  lowBalance,
  largePayment,
  incomeFall,
  drain,
  outflowJump,
  activityJump,
  onePayee,
  unlikeBefore,
  straightOut,
  refusedPayment,
  bankGap,
];
export const ruleById = (id: string) => RULES.find((r) => r.id === id);

export const booksOf = (x: Omit<Books, "days">): Books => ({ ...x, days: byDay(x.opening, x.openedOn, x.entries) });
export const checkAll = (b: Books) => RULES.flatMap((r) => r.check(b).map((a) => ({ ...a, rule: r.id })));
