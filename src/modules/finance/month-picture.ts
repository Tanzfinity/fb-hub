import { budgetView } from "./budget-table";
import { expectedMonth, type SoFar } from "./month-so-far";
import { groupOf } from "./overview";
import { buildView, isPartial, type PlView } from "./profit-loss";
import type { FinRow, LineKey } from "./statement";

/** What the first screens show of a month: a place, and the business with its properties. Pure. */

export type Picture = {
  /** expected: what a month that is not over ends at. so_far: not over, and without a budget to go by. actual: over. */
  kind: "expected" | "so_far" | "actual";
  /** What is compared with the budget. */
  now: PlView;
  /** What happened, up to the last complete day. The same as `now` when the month is over. */
  soFar: PlView;
  plan: PlView | null;
  /** Costs counted at their budget, because nobody has entered them. */
  atBudget: LineKey[];
  /** How the budget of the sales is spread over the days of the month. */
  by: "weekdays" | "days";
};
type Made = Omit<Picture, "now" | "soFar" | "plan"> & {
  now: FinRow[];
  soFar: FinRow[];
};
type Common = { month: string; seesPay: boolean };

function made(rows: FinRow[], plan: FinRow[] | null, soFar: SoFar | null): Made {
  if (!soFar) return { kind: "actual", now: rows, soFar: rows, atBudget: [], by: "days" };
  const { soFar: far, expected, atBudget, by } = expectedMonth(rows, plan, soFar);
  return plan
    ? { kind: "expected", now: expected, soFar: far, atBudget, by }
    : { kind: "so_far", now: far, soFar: far, atBudget: [], by };
}

const show = (
  rows: FinRow[],
  {
    place,
    places,
    seesPay,
    open,
  }: { place: string | null; places: string[]; seesPay: boolean } & {
    open: boolean;
  },
) => buildView(rows, { place, seesPay, open, inUse: () => places });

/** `soFar` null: the month is over. */
export function pictureOf(
  o: Common & {
    place: string | null;
    rows: FinRow[];
    plan: FinRow[] | null;
    soFar: SoFar | null;
  },
): Picture {
  const { now, soFar, ...rest } = made(o.rows, o.plan, o.soFar);
  const on = {
    place: o.place,
    places: o.place === null ? [] : [o.place],
    seesPay: o.seesPay,
    open: o.soFar !== null,
  };
  return {
    ...rest,
    now: show(now, on),
    soFar: soFar === now ? show(now, on) : show(soFar, on),
    plan: o.plan && budgetView(o.plan, o.place, o.seesPay),
  };
}

/**
 * The budget of the business less those of its properties: what it plans to sell and pay itself. null when a property has more of a line
 * than the business: then the budgets were not made to go together. Nothing is left out: a hidden or missing amount stays one.
 */
export function centralBudget(whole: FinRow[], properties: FinRow[][]): FinRow[] | null {
  const parts = properties.flat();
  const keys = new Map<string, FinRow>();
  for (const r of [...whole, ...parts]) keys.set(`${r.area} ${r.line}`, r);
  const list: FinRow[] = [];
  for (const { area, line, month } of keys.values()) {
    const [all, own] = [whole, parts].map((l) =>
      l.filter((r) => r.area === area && r.line === line),
    );
    const open = [...all, ...own].find((r) => r.amountPence === null);
    const rest = [all, own].map((l) => l.reduce((n, r) => n + (r.amountPence ?? 0), 0));
    if (open) list.push({ ...open, locationId: null, area, line });
    else if (rest[0] < rest[1]) return null;
    else if (rest[0] > rest[1])
      list.push({
        locationId: null,
        month,
        area,
        line,
        amountPence: rest[0] - rest[1],
        status: "ok",
        source: "budget",
      });
  }
  return list;
}

export type BusinessPicture = {
  whole: Picture;
  places: { id: string; picture: Picture }[];
  /** What the business itself sells and pays; null when there is nothing, or the person covers only properties. */
  central: Picture | null;
};
/**
 * The business is the sum of its properties and of what it pays itself, so a bill that is still to come at one of them never covers what
 * another spent too much. `plan` undefined: the person covers some properties and not the business.
 */
export function wholePicture(
  o: Common & {
    rows: FinRow[];
    plan: FinRow[] | null | undefined;
    plans: Map<string, FinRow[] | null>;
    soFar: SoFar | null;
  },
): BusinessPicture {
  const only = (id: string | null): SoFar | null =>
    o.soFar && {
      ...o.soFar,
      // The business itself has no days of its own; the pay of a property is never its.
      places:
        id === null
          ? o.soFar.places.map((p) => (p.locationId === null ? p : { ...p, wages: [] }))
          : o.soFar.places.filter((p) => p.locationId === id),
    };
  const ids = [...o.plans.keys()];
  const own = (id: string | null) => o.rows.filter((r) => r.locationId === id);
  const budgets = ids.map((id) => o.plans.get(id) ?? null);
  const all = budgets.every((b) => b !== null) ? (budgets as FinRow[][]) : null;
  const rest = all && o.plan ? centralBudget(o.plan, all) : null;
  const places = ids.map((id, i) => ({
    id,
    picture: pictureOf({ ...o, place: id, rows: own(id), plan: budgets[i], soFar: only(id) }),
  }));
  const central =
    o.plan === undefined || (own(null).length === 0 && !rest?.length)
      ? null
      : pictureOf({ ...o, place: null, rows: own(null), plan: rest, soFar: only(null) });

  const wholePlan = o.plan === undefined ? (all ? all.flat() : null) : o.plan;
  const sum = rest || (o.plan === undefined && all);
  if (!sum || !wholePlan) {
    const whole = pictureOf({ ...o, place: null, plan: wholePlan });
    return { whole, places, central };
  }
  const parts = [
    ...ids.map((id, i) => made(own(id), budgets[i], only(id))),
    ...(o.plan === undefined ? [] : [made(own(null), rest, only(null))]),
  ];
  const on = { place: null, places: ids, seesPay: o.seesPay, open: o.soFar !== null };
  const whole: Picture = {
    kind: parts[0]?.kind ?? "actual",
    now: show(
      parts.flatMap((p) => p.now),
      on,
    ),
    soFar: show(
      parts.flatMap((p) => p.soFar),
      on,
    ),
    plan: budgetView(wholePlan, null, o.seesPay),
    atBudget: [...new Set(parts.flatMap((p) => p.atBudget))],
    by: parts.every((p) => p.by === "weekdays") ? "weekdays" : "days",
  };
  return { whole, places, central };
}

/**
 * EBITDA without the groups that the business says a property's manager can't change; null when it is not known, also when nobody
 * entered a cost that counts.
 */
export function siteProfit(view: PlView, leavesOut: ("shared" | "property")[]): number | null {
  const cells = [groupOf(view, "ebitda"), ...leavesOut.map((k) => groupOf(view, k))];
  if (cells.some((c) => c.pence === null && c.word !== "held_by_business")) return null;
  const [all, ...out] = cells;
  for (const what of ["unentered", "unknown"] as const)
    if (all[what].some((l) => !out.some((c) => c[what].includes(l)))) return null;
  return cells.reduce((n, c) => n + (c.pence ?? 0), 0);
}

export type TrendMonth = {
  month: string;
  now: number | null;
  plan: number | null;
  /** Why there is no amount. */
  why: "hidden" | "missing" | null;
};
/** EBITDA of each month beside its budget. `last`: the month on show, as the page has it. */
export function trendOf(o: {
  months: string[];
  rows: FinRow[];
  plans: Map<string, FinRow[]>;
  place: string | null;
  seesPay: boolean;
  /** Sales, for somebody who may not see the profit. */
  of: "ebitda" | "sales";
  last: { now: number | null; plan: number | null; why?: TrendMonth["why"] };
}): TrendMonth[] {
  return o.months.map((month, i) => {
    if (i === o.months.length - 1)
      return { month, why: o.last.now === null ? "missing" : null, ...o.last };
    const rows = o.rows.filter((r) => r.month === month);
    const budget = o.plans.get(month);
    const plan = budget ? groupOf(budgetView(budget, o.place, o.seesPay), o.of).pence : null;
    // Only what was entered counts: a month with a gap has no profit yet.
    const cell = rows.length
      ? groupOf(
          show(rows, {
            place: o.place,
            places: [...new Set(rows.flatMap((r) => r.locationId ?? []))],
            seesPay: o.seesPay,
            open: false,
          }),
          o.of,
        )
      : null;
    const known = cell && !isPartial(cell) ? cell.pence : null;
    return {
      month,
      now: known,
      plan,
      why: known !== null ? null : cell?.word === "hidden" ? "hidden" : "missing",
    };
  });
}
