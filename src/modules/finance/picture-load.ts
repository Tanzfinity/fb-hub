import "server-only";
import { cache } from "react";
import type { Workspace } from "@/core/tenancy";
import { loadPlan, loadPlanMonths } from "./budget-load";
import { loadMonth, loadRows, loadSoFar, refreshMonth, type FinanceMonth } from "./data";
import { gapsOf, monthGaps, type Gaps } from "./month-gaps";
import { wholePicture, type BusinessPicture, type Picture } from "./month-picture";
import type { SoFar } from "./month-so-far";
import { addMonths } from "./months";
import type { FinRow } from "./statement";
import { locationsIn, type FinanceSetup } from "./setup";

export type MonthPicture = {
  picture: Picture;
  /** Every property of the picture, and what the business itself pays. Empty with accounts of the whole business. */
  places: BusinessPicture["places"];
  central: Picture | null;
  /** null: the month is over. */
  soFar: SoFar | null;
  gaps: Gaps;
  month: FinanceMonth;
  /** Something of it can still be closed by this person. */
  closable: boolean;
  /** False: something newer may be missing. */
  current: boolean;
};

/** A month of one property, or (null) of everything the person covers. `now`: this month. Null while it is being worked out. */
export const loadPicture = cache(async function loadPicture(
  ws: Workspace,
  setup: FinanceSetup,
  place: string | null,
  month: string,
  now: string,
): Promise<MonthPicture | null> {
  const seesPay = setup.sees_pay;
  const span = { from: month, to: month };
  const all = locationsIn(setup, month).map((l) => l.id);
  const ids = place === null ? all : [place];
  // The whole business in one question; somebody who covers only some properties is refused that.
  const whole = place === null && setup.whole_business;
  const asked = whole ? [null] : ids;
  const open = month >= now;
  // The database works on one month of a business at a time, so nothing reads it before.
  await refreshMonth(ws, setup, month);
  const plan = (id: string | null) => loadPlan(ws, id, span, { seesPay, part: null });
  const [rows, loaded, soFar, plans, budget] = await Promise.all([
    Promise.all(asked.map((id) => loadRows(ws, id, month, month))),
    loadMonth(ws, setup, month),
    open ? Promise.all(asked.map((id) => loadSoFar(ws, id, month))) : null,
    Promise.all(ids.map(plan)),
    whole ? plan(null) : undefined,
  ]);
  if (!loaded || rows.some((r) => r === null)) return null;
  const data = rows.flatMap((r) => r ?? []);
  const gaps = gapsOf(monthGaps(setup, loaded, month), place);
  const far = soFar && { ...soFar[0], places: soFar.flatMap((s) => s.places) };
  const made = wholePicture({
    month,
    seesPay,
    rows: data.flatMap((d) => d.rows),
    plan: budget === undefined ? undefined : (budget?.rows ?? null),
    // The accounts of the whole business don't say which property an amount belongs to.
    plans: new Map<string, FinRow[] | null>(
      whole && gaps.whole ? [] : ids.map((id, i) => [id, plans[i]?.rows ?? null]),
    ),
    soFar: far,
  });
  const one = place !== null ? made.places[0].picture : made.whole;
  // As loaded, a budget of the whole business knows where each property has its costs.
  const beside = place !== null ? plans[0] : budget;
  return {
    picture: beside && one.plan ? { ...one, plan: beside.view } : one,
    places: made.places,
    central: made.central,
    soFar: far,
    gaps,
    month: loaded,
    closable: data.some((d) =>
      d.months.some((m) => m.status !== "locked" && (seesPay || m.totals !== "ended")),
    ),
    current: data.every((d) => d.current),
  };
});

/** The 12 months before `month`, for the chart: as they were last worked out. Null when there is no one amount for them. */
export async function loadYearBefore(
  ws: Workspace,
  setup: FinanceSetup,
  place: string | null,
  month: string,
) {
  if (place === null && !setup.whole_business) return null;
  const span = { from: addMonths(month, -12), to: addMonths(month, -1) };
  const [data, plans] = await Promise.all([
    loadRows(ws, place, span.from, span.to, false),
    loadPlanMonths(ws, place, span),
  ]);
  return data && { rows: data.rows, plans };
}
