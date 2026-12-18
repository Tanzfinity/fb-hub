/**
 * Sickness cost (roadmap idea-03): rows from `sickness_cost()` per month and site, and their
 * totals. Statutory Sick Pay figures are estimates (the payroll provider confirms them); cover is
 * costed at the cover person's budget cost rate.
 */

export type SicknessRow = {
  month: string;
  locationId: string | null;
  people: number;
  sickDays: number;
  sspDays: number;
  sspPence: number;
  sspUnknown: number;
  coveredShifts: number;
  coverMinutes: number;
  coverPence: number;
  coverUncosted: number;
  uncoveredShifts: number;
};

export type SicknessTotals = {
  sickDays: number;
  sspDays: number;
  sspPence: number;
  sspUnknown: number;
  coveredShifts: number;
  coverMinutes: number;
  coverPence: number;
  coverUncosted: number;
  uncoveredShifts: number;
  totalPence: number;
};

type Raw = Record<string, unknown>;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

/** Rows as `sickness_cost()` returns them (bigints may arrive as strings). */
export function toSicknessRows(data: readonly Raw[] | null | undefined): SicknessRow[] {
  return (data ?? []).map((r) => ({
    month: String(r.month_start),
    locationId: typeof r.location_id === "string" ? r.location_id : null,
    people: num(r.people),
    sickDays: num(r.sick_days),
    sspDays: num(r.ssp_days),
    sspPence: num(r.ssp_pence),
    sspUnknown: num(r.ssp_unknown),
    coveredShifts: num(r.covered_shifts),
    coverMinutes: num(r.cover_minutes),
    coverPence: num(r.cover_pence),
    coverUncosted: num(r.cover_uncosted),
    uncoveredShifts: num(r.uncovered_shifts),
  }));
}

/** Every figure added up; the total cost is the SSP estimate plus the cost of cover. */
export function totalSickness(rows: readonly SicknessRow[]): SicknessTotals {
  const t: SicknessTotals = {
    sickDays: 0,
    sspDays: 0,
    sspPence: 0,
    sspUnknown: 0,
    coveredShifts: 0,
    coverMinutes: 0,
    coverPence: 0,
    coverUncosted: 0,
    uncoveredShifts: 0,
    totalPence: 0,
  };
  for (const r of rows) {
    t.sickDays += r.sickDays;
    t.sspDays += r.sspDays;
    t.sspPence += r.sspPence;
    t.sspUnknown += r.sspUnknown;
    t.coveredShifts += r.coveredShifts;
    t.coverMinutes += r.coverMinutes;
    t.coverPence += r.coverPence;
    t.coverUncosted += r.coverUncosted;
    t.uncoveredShifts += r.uncoveredShifts;
  }
  t.totalPence = t.sspPence + t.coverPence;
  return t;
}

/** Months in date order, each with its site rows and totals. */
export function groupByMonth(rows: readonly SicknessRow[]) {
  const months = new Map<string, SicknessRow[]>();
  for (const r of [...rows].sort((a, b) => a.month.localeCompare(b.month))) {
    const list = months.get(r.month) ?? [];
    list.push(r);
    months.set(r.month, list);
  }
  return [...months].map(([month, list]) => ({ month, rows: list, total: totalSickness(list) }));
}

/** The first day of the month five months back, to today: six months including this one. */
export function defaultSicknessPeriod(today: string): { from: string; to: string } {
  const [y, m] = today.split("-").map(Number) as [number, number];
  const idx = y * 12 + (m - 1) - 5;
  const fy = Math.floor(idx / 12);
  const fm = (idx % 12) + 1;
  return { from: `${fy}-${String(fm).padStart(2, "0")}-01`, to: today };
}
