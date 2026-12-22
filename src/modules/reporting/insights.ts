/**
 * Pure helpers for the management reports (Phase 6C): the previous period,
 * changes against it, labour against budget and sales, and food safety totals.
 * No database access, so they can be unit-tested.
 */
import { addDays } from "@/core/time";

/** Number of days from `from` to `to`, both included. */
export function daysIn(from: string, to: string): number {
  return (
    Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1
  );
}

/** The period of the same length that ends the day before `from`. */
export function previousPeriod(from: string, to: string): { from: string; to: string } {
  const n = daysIn(from, to);
  return { from: addDays(from, -n), to: addDays(from, -1) };
}

export type Tone = "good" | "bad" | "same" | "neutral";

/**
 * Change against the previous period. `goodWhen` says which direction is better;
 * "neutral" for measures where neither is (hours worked, issues reported).
 * Null when either side is unknown, so nothing is shown rather than a made-up change.
 */
export function change(
  current: number | null,
  previous: number | null,
  goodWhen: "up" | "down" | "neutral",
): { delta: number; tone: Tone } | null {
  if (current === null || previous === null) return null;
  const delta = Math.round((current - previous) * 10) / 10;
  if (delta === 0) return { delta, tone: "same" };
  if (goodWhen === "neutral") return { delta, tone: "neutral" };
  const up = delta > 0;
  return { delta, tone: up === (goodWhen === "up") ? "good" : "bad" };
}

export type LabourRow = {
  location_id: string;
  name: string;
  planned_minutes: number;
  training_minutes: number;
  open_shifts: number;
  /** Null when no clocked time is visible to the person. */
  worked_minutes: number | null;
  budget_hours: number | null;
  budget_cost_pence: number | null;
  forecast_covers: number | null;
  forecast_sales_pence: number | null;
  forecast_days: number;
  /** False when the budget and forecast are not the person's to see (they run one department). */
  property_totals?: boolean;
  /** Takings (public.sales_daily), added by withActualSales(); null when none. */
  actual_sales_pence?: number | null;
  actual_covers?: number | null;
  actual_days?: number;
};

/** The parts of a public.sales_daily() row the labour figures use. */
export type SalesFigure = {
  location_id: string;
  day: string;
  net_pence: number;
  covers: number | null;
};

/** Adds each property's takings (every type of sale), covers and days with figures. */
export function withActualSales(rows: LabourRow[], sales: SalesFigure[]): LabourRow[] {
  return rows.map((row) => {
    const mine = sales.filter((s) => s.location_id === row.location_id);
    return {
      ...row,
      actual_sales_pence: mine.length ? mine.reduce((a, s) => a + s.net_pence, 0) : null,
      actual_covers: addNullable(mine.map((s) => s.covers)),
      actual_days: new Set(mine.map((s) => s.day)).size,
    };
  });
}

export type FoodSafetyRow = {
  location_id: string;
  name: string;
  readings: number;
  out_of_range: number;
  equipment_days: number;
  equipment_days_logged: number;
  cleaning_due: number;
  cleaning_done: number;
  cleaning_late: number;
  cleaning_missed: number;
  deliveries: number;
  deliveries_rejected: number;
  deliveries_with_issue: number;
  incidents: number;
  incidents_open: number;
  actions_opened: number;
  actions_resolved: number;
  /** A median cannot be added up, so totals over several properties leave it null. */
  actions_median_hours: number | null;
};

/** Adds nullable numbers: null only when every value is null. */
function addNullable(values: (number | null)[]): number | null {
  const known = values.filter((v): v is number => v !== null);
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
}

/** One total row for several properties. */
export function sumLabour(rows: LabourRow[]): LabourRow {
  const sum = (k: keyof LabourRow) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  // With one property's budget or forecast missing, a total would compare unlike things.
  const totals = rows.every((r) => r.property_totals !== false);
  const forAll = (values: (number | null)[]) => (totals ? addNullable(values) : null);
  return {
    location_id: "",
    name: "",
    planned_minutes: sum("planned_minutes"),
    training_minutes: sum("training_minutes"),
    open_shifts: sum("open_shifts"),
    worked_minutes: addNullable(rows.map((r) => r.worked_minutes)),
    budget_hours: round1(forAll(rows.map((r) => r.budget_hours))),
    budget_cost_pence: forAll(rows.map((r) => r.budget_cost_pence)),
    forecast_covers: forAll(rows.map((r) => r.forecast_covers)),
    forecast_sales_pence: forAll(rows.map((r) => r.forecast_sales_pence)),
    forecast_days: sum("forecast_days"),
    property_totals: totals,
    actual_sales_pence: addNullable(rows.map((r) => r.actual_sales_pence ?? null)),
    actual_covers: addNullable(rows.map((r) => r.actual_covers ?? null)),
    actual_days: sum("actual_days"),
  };
}

export function sumFoodSafety(rows: FoodSafetyRow[]): FoodSafetyRow {
  const sum = (k: keyof FoodSafetyRow) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  return {
    location_id: "",
    name: "",
    readings: sum("readings"),
    out_of_range: sum("out_of_range"),
    equipment_days: sum("equipment_days"),
    equipment_days_logged: sum("equipment_days_logged"),
    cleaning_due: sum("cleaning_due"),
    cleaning_done: sum("cleaning_done"),
    cleaning_late: sum("cleaning_late"),
    cleaning_missed: sum("cleaning_missed"),
    deliveries: sum("deliveries"),
    deliveries_rejected: sum("deliveries_rejected"),
    deliveries_with_issue: sum("deliveries_with_issue"),
    incidents: sum("incidents"),
    incidents_open: sum("incidents_open"),
    actions_opened: sum("actions_opened"),
    actions_resolved: sum("actions_resolved"),
    actions_median_hours: rows.length === 1 ? rows[0].actions_median_hours : null,
  };
}

const ratio = (part: number | null, whole: number | null) =>
  part === null || whole === null || whole <= 0 ? null : part / whole;
const round1 = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);
const pctOf = (r: number | null) => (r === null ? null : r * 100);

/**
 * Labour measures for one property or a total. Hours worked come from clock
 * records when visible, otherwise rota hours are used for the per-hour figures.
 * `costPence` is the worked labour cost, only for people allowed to see pay.
 */
export function labourMeasures(row: LabourRow, costPence: number | null = null) {
  const planned = row.planned_minutes / 60;
  const worked = row.worked_minutes === null ? null : row.worked_minutes / 60;
  const labourHours = worked ?? planned;
  // Takings win; the forecast is a labelled fallback.
  const actual = row.actual_sales_pence ?? null;
  const sales = actual ?? row.forecast_sales_pence;
  const salesBasis: "actual" | "forecast" | null =
    actual !== null ? "actual" : sales !== null ? "forecast" : null;
  const covers = actual !== null ? (row.actual_covers ?? null) : row.forecast_covers;
  const pct = (n: number | null) => (n === null ? null : Math.round(n * 100));
  return {
    plannedHours: round1(planned)!,
    workedHours: round1(worked),
    budgetHours: row.budget_hours,
    /** Rota hours as a % of the budget. */
    plannedVsBudget: pct(ratio(planned, row.budget_hours)),
    /** Clocked hours as a % of rota hours. */
    workedVsPlanned: pct(ratio(worked, planned || null)),
    /** True when per-hour figures use clocked hours, false when rota hours. */
    usesWorked: worked !== null,
    salesPerHourPence: sales === null || labourHours <= 0 ? null : Math.round(sales / labourHours),
    coversPerHour: round1(ratio(covers, labourHours || null)),
    /** Whether sales figures are takings or the forecast. */
    salesBasis,
    /** Labour cost as a % of sales (takings, else forecast; one decimal). */
    labourPercent: costPence === null ? null : round1(pctOf(ratio(costPence, sales))),
    costVsBudget: pct(ratio(costPence, row.budget_cost_pence)),
  };
}

/** Food safety measures; percentages are whole numbers or null when nothing was due. */
export function foodSafetyMeasures(row: FoodSafetyRow) {
  const pct = (part: number, whole: number) =>
    whole > 0 ? Math.round((part / whole) * 100) : null;
  return {
    loggedPercent: pct(row.equipment_days_logged, row.equipment_days),
    outOfRangePercent: pct(row.out_of_range, row.readings),
    cleaningPercent: pct(row.cleaning_done + row.cleaning_late, row.cleaning_due),
    cleaningOnTimePercent: pct(row.cleaning_done, row.cleaning_due),
    deliveryIssues: row.deliveries_rejected + row.deliveries_with_issue,
  };
}
