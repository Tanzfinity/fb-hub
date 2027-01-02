import { z } from "zod";
import { isPayLine } from "./setup";
import { LINE_KEYS, lineSection, type Area, type FinRow, type LineKey } from "./statement";

/**
 * A month that is not over: what was sold and paid up to the last complete day, and what the month is expected to end at. Expected is
 * what happened so far, with the budget of the days that are left; so its difference to the budget is the difference so far. Pure.
 *
 *  - Sales, stock and clocked pay run with the days. The budget is spread over them by the business's own week, or equally.
 *    Where sales are typed for the whole month, stock counts as any other cost.
 *  - Any other cost counts at its budget until more than that was entered: a first small bill does not mean that no other will come.
 *    A cost that is the same every month, or that somebody said was nothing, is known.
 *  - A cost that nobody entered counts at its budget and is named. Sales that did not arrive are unknown: never £0, never the budget.
 */

const day = z.string();
const line = z.enum(LINE_KEYS as [LineKey, ...LineKey[]]);
/** What public.fin_so_far() returns (migration 20270112100005). */
export const soFarSchema = z
  .object({
    month: day,
    over_to: day,
    places: z.array(
      z
        .object({
          location_id: z.string().nullable(),
          last_day: day,
          missing: z.array(z.object({ day, sales: z.array(line) })),
          closed: z.array(day),
          streams: z.array(
            z.object({
              line,
              pence: z.number().nullable(),
              days: z.array(z.object({ day, pence: z.number() })),
              weekday: z.array(z.number()).length(7).nullable(),
            }),
          ),
          wages: z
            .array(
              z.object({
                area: z.string().transform((a) => a as Area),
                line,
                pence: z.number().nullable(),
                status: z.enum(["estimate", "missing"]),
                source: z.string(),
              }),
            )
            .nullable(),
        })
        .transform(({ location_id, last_day, ...p }) => ({
          locationId: location_id,
          lastDay: last_day,
          ...p,
        })),
    ),
  })
  .transform(({ over_to, ...x }) => ({ ...x, overTo: over_to }));
export type SoFar = z.output<typeof soFarSchema>;
export type SoFarPlace = SoFar["places"][number];

export type BudgetShare = {
  soFar: number;
  left: number;
  /** How it is spread over the days: by the business's own week, or equally. */
  by: "weekdays" | "days";
};

/** Every day of a month with its weekday, Monday 0. */
function daysOf(month: string): { day: string; weekday: number }[] {
  const [y, m] = month.split("-").map(Number);
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => ({
    day: `${month.slice(0, 8)}${String(i + 1).padStart(2, "0")}`,
    weekday: (new Date(Date.UTC(y, m - 1, i + 1)).getUTCDay() + 6) % 7,
  }));
}

type Ends = {
  /** Places where nothing of the line was entered yet: all of their budget is left. */
  none?: ReadonlySet<string | null>;
  /** Places whose amount is the whole month: none of it is left. */
  whole?: ReadonlySet<string | null>;
};

/** The budget of a line for the days that are over, and for those that are left. */
export function budgetSoFar(
  pence: number,
  key: LineKey,
  month: string,
  places: SoFarPlace[],
  { none, whole }: Ends = {},
): BudgetShare {
  const sales = lineSection(key) === "sales";
  const properties = places.filter((p) => p.locationId !== null);
  const all = properties.length ? properties : places;
  const own = all.filter(
    (p) =>
      !sales ||
      p.streams.some((s) => s.line === key) ||
      none?.has(p.locationId) ||
      whole?.has(p.locationId),
  );
  const counted = own.length ? own : all;
  const week = (p: SoFarPlace) => {
    const lists = p.streams.flatMap((s) =>
      s.weekday && (!sales || s.line === key) ? [s.weekday] : [],
    );
    const sum = Array.from({ length: 7 }, (_, d) => lists.reduce((n, w) => n + w[d], 0));
    return sum.some((n) => n > 0) ? sum : null;
  };
  const weeks = counted.map(week);
  const days = daysOf(month);
  const spread = (weigh: (i: number, weekday: number) => number) => {
    let [over, total] = [0, 0];
    counted.forEach((p, i) => {
      const gone = new Set(p.missing.flatMap((m) => (sales && m.sales.includes(key) ? m.day : [])));
      for (const d of days) {
        if (p.closed.includes(d.day)) continue;
        const weight = weigh(i, d.weekday);
        total += weight;
        if (
          whole?.has(p.locationId) ||
          (!none?.has(p.locationId) && d.day <= p.lastDay && !gone.has(d.day))
        )
          over += weight;
      }
    });
    return total > 0 ? over / total : null;
  };
  const usual = weeks.every((w) => w !== null) ? spread((i, d) => weeks[i]![d]) : null;
  const share = usual ?? spread(() => 1) ?? 1;
  const soFar = Math.round(pence * share);
  return { soFar, left: pence - soFar, by: usual === null ? "days" : "weekdays" };
}

const NOT_ENTERED = new Set(["not_entered", "stock_not_entered", "budgeted", "budgeted_anywhere"]);
/** Nobody has entered it, nothing says how much of it was used, or the part of Taventra that would count it is not used. */
const absent = (r: FinRow) =>
  r.amountPence === null &&
  (r.status === "not_entered" ||
    r.status === "not_known" ||
    r.status === "not_connected" ||
    (r.status === "missing" && NOT_ENTERED.has(r.source)));
/** The same every month, or somebody said that it was nothing. */
const known = (r: FinRow) =>
  r.source === "regular" ||
  r.source === "regular_no_company" ||
  r.source === "nothing_spent" ||
  r.source === "not_used";
const clocked = (r: FinRow) => isPayLine(r.line) && r.source.startsWith("clock");
const aboveEbitda = (r: FinRow) => !["below", "memo"].includes(lineSection(r.line));

export type ExpectedMonth = {
  /** What was sold and spent up to the last complete day. Costs that are not by day are as they were entered. */
  soFar: FinRow[];
  /** Down to EBITDA. Empty without a budget. */
  expected: FinRow[];
  /** Counted at their budget, because nobody has entered them. */
  atBudget: LineKey[];
  /** How the budget of the sales is spread over the days. */
  by: BudgetShare["by"];
};

/**
 * `rows`: the month as public.fin_profit_and_loss() gives it. `budget`: the approved budget of the same place, whole month; null: none.
 */
export function expectedMonth(rows: FinRow[], budget: FinRow[] | null, at: SoFar): ExpectedMonth {
  const by = new Map(at.places.map((p) => [p.locationId, p]));
  // A property that was closed until now has sold nothing, as on the first day.
  const begun = (p: SoFarPlace) =>
    daysOf(at.month).some((d) => d.day <= at.overTo && !p.closed.includes(d.day));
  const stream = (r: FinRow) => by.get(r.locationId)?.streams.find((s) => s.line === r.line);
  const soFar: FinRow[] = [
    ...rows.flatMap((r) => {
      const place = by.get(r.locationId);
      if (clocked(r) && place?.wages) return [];
      const s = stream(r);
      if (!s || s.pence === null || (begun(place!) && s.days.length === 0)) return [r];
      return [{ ...r, amountPence: s.pence, status: "ok" as const }];
    }),
    ...at.places.flatMap((p) =>
      (p.wages ?? []).map((w) => ({
        locationId: p.locationId,
        month: at.month,
        area: w.area,
        line: w.line,
        amountPence: w.pence,
        status: w.status,
        source: w.source,
      })),
    ),
  ];
  if (!budget) return { soFar, expected: [], atBudget: [], by: "days" };

  const expected: FinRow[] = [];
  const atBudget = new Set<LineKey>();
  let spreadBy: BudgetShare["by"] = "weekdays";
  // Stock runs with the days where sales do. Beside sales typed for the whole month it would look over budget by the days that are left.
  const daily = at.places.some((p) => p.streams.some((x) => x.days.length > 0));
  const plans = budget.filter(aboveEbitda);
  const now = soFar.filter(aboveEbitda);
  const left = (area: FinRow["area"], key: LineKey, amountPence: number, place: string | null) => ({
    locationId: place,
    month: at.month,
    area,
    line: key,
    amountPence,
    status: "estimate" as const,
    source: "budget_left",
  });
  for (const key of LINE_KEYS) {
    const own = now.filter((r) => r.line === key);
    const plan = plans.filter((r) => r.line === key);
    if (!plan.length) {
      expected.push(...own);
      continue;
    }
    const unknown = plan.filter((r) => r.amountPence === null);
    if (unknown.length) {
      // Its budget is hidden or was never filled in, so nobody knows where the line ends.
      expected.push(...own, ...unknown);
      continue;
    }
    if (own.some((r) => r.status === "held_by_business")) {
      expected.push(...own);
      continue;
    }
    const entered = own.filter((r) => !absent(r));
    const section = lineSection(key);
    // Sales without a row are events or treatments of which none is finished yet: nothing is sold so far, and nobody has to enter it.
    if ((own.length === 0 && section !== "sales") || entered.length < own.length) atBudget.add(key);
    expected.push(...entered);
    const total = plan.reduce((n, r) => n + r.amountPence!, 0);
    const spent = entered.reduce((n, r) => n + (r.amountPence ?? 0), 0);
    const byDay =
      section === "sales" ||
      (section === "stock" && daily) ||
      (isPayLine(key) && entered.some(clocked));
    let rest: number;
    if (byDay) {
      const has = new Set(entered.map((r) => r.locationId));
      const share = budgetSoFar(total, key, at.month, at.places, {
        none: new Set(
          own.filter((r) => absent(r) && !has.has(r.locationId)).map((r) => r.locationId),
        ),
        whole: new Set(
          entered
            .filter((r) =>
              section === "sales" ? r.source === "typed" : isPayLine(key) && !clocked(r),
            )
            .map((r) => r.locationId),
        ),
      });
      rest = own.length === 0 && section !== "sales" ? total : share.left;
      if (section === "sales" && share.by === "days") spreadBy = "days";
      // Every part of the business gets its own share of what is left.
      let given = 0;
      plan.forEach((r, i) => {
        const part =
          i === plan.length - 1
            ? rest - given
            : total === 0
              ? 0
              : Math.round((rest * r.amountPence!) / total);
        given += part;
        if (part !== 0) expected.push(left(r.area, key, part, r.locationId));
      });
      continue;
    }
    // The rent of one property says nothing about that of another. What the business pays itself is for all of them.
    const has = new Set(entered.map((r) => r.locationId));
    const settled =
      entered.length > 0 &&
      entered.length === own.length &&
      entered.every(known) &&
      (entered.every((r) => r.locationId === null) ||
        at.places.every((p) => p.locationId === null || has.has(p.locationId)));
    rest = settled ? 0 : Math.max(0, total - spent);
    // First where the most of the budget is left.
    const open = plan
      .map((r) => ({
        r,
        short:
          r.amountPence! -
          entered.filter((e) => e.area === r.area).reduce((n, e) => n + (e.amountPence ?? 0), 0),
      }))
      .filter((x) => x.short > 0)
      .sort((a, b) => b.short - a.short);
    for (const { r, short } of open) {
      const part = Math.min(rest, short);
      rest -= part;
      if (part > 0) expected.push(left(r.area, key, part, r.locationId));
    }
  }
  return { soFar, expected, atBudget: LINE_KEYS.filter((k) => atBudget.has(k)), by: spreadBy };
}

export type Worked = { minutes: number; pence: number };
/**
 * Why pay differs from the plan: the hours at the planned rate, and the rate for the hours that were worked. The two add up to the
 * difference. null without planned hours.
 */
export function hoursAndRate(plan: Worked, actual: Worked): { hours: number; rate: number } | null {
  if (plan.minutes <= 0) return null;
  const hours = Math.round(((actual.minutes - plan.minutes) * plan.pence) / plan.minutes);
  return { hours, rate: actual.pence - plan.pence - hours };
}
