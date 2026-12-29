/** The HR plan: what the database answers (hr_plan, hr_plan_cost, hr_headcount), and small sums over it. Pure. */

export type TrendMonth = {
  month: string;
  start: number;
  people: number;
  joined: number;
  left: number;
  /** Fewer than five people: neither hours nor sick days. */
  few: boolean;
  contracted_hours: number | null;
  no_hours: number | null;
  worked_minutes: number | null;
  sick_days: number | null;
};
export type Plan<Goal> = {
  today: string;
  whole: boolean;
  rota: boolean;
  time: boolean;
  months: TrendMonth[];
  year: { from: string; start: number; end: number; leavers: number };
  reasons: { left: number; rows: { reason: string; n: number }[] | null; others: number | null };
  filled: { n: number; days: number | null } | null;
  goals: Goal[];
};
export type CostMonth = {
  month: string;
  pence: number | null;
  why: "none" | "few" | "near" | null;
  /** Somebody's pay isn't recorded, so the sum leaves them out. */
  unknown: boolean | null;
};

export type Planned = { places: number; hours: number } | null;
export type CostWhy = "none" | "no_band" | "few" | null;
export type HeadcountRow = {
  location_id: string;
  place: string;
  position_id: string;
  position: string;
  in_post: number;
  open: number;
  coming: number;
  seen: string | null;
  department_id: string | null;
  hours_week: number | null;
  pay_type: "hourly" | "salary" | null;
  now: number | null;
  planned: Planned[];
  changes: { from: string; places: number }[];
  cost?: number | null;
  cost_why?: CostWhy;
};
type Named = { id: string; name: string };
export type Headcount = {
  year: string;
  today: string;
  finance: boolean;
  no_position: number;
  rows: HeadcountRow[];
  places: Named[];
  positions: Named[];
  departments: (Named & { location_id: string | null })[];
  cost?: { why: CostWhy; total: number | null; rates_until: string | null };
};
export type HeadcountOffer = {
  why: "not_draft" | "no_plan" | "no_band" | "few" | null;
  missing: string[] | null;
  total: number | null;
  seen: string;
  replaces: boolean;
  rise: boolean;
  rates_until: string | null;
  on: string | null;
  by: string | null;
  changed: boolean;
  edited: boolean;
};

/** The first of the month, `n` months on. */
export function monthOn(month: string, n: number) {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
}
export const yearMonths = (year: string) => Array.from({ length: 12 }, (_, i) => monthOn(year, i));

/** Today's plan against the people in post, on the way and wanted: places still without a vacancy, or more than planned. */
export function gapOf(r: Pick<HeadcountRow, "now" | "in_post" | "coming" | "open">) {
  if (r.now === null) return null;
  const n = r.now - r.in_post - r.coming - r.open;
  return { kind: n > 0 ? "short" : n < 0 ? "over" : "even", n: Math.abs(n) } as const;
}

/** No plan today, but one that starts later: that one. */
export function startsLater(r: Pick<HeadcountRow, "now" | "changes">) {
  return r.now === null ? (r.changes[0] ?? null) : null;
}

/** The months of a year with the same plan, together. */
export function spansOf(year: string, planned: Planned[]) {
  const list: { from: string; to: string; plan: Planned }[] = [];
  yearMonths(year).forEach((month, i) => {
    const plan = planned[i] ?? null;
    const last = list.at(-1);
    if (last && last.plan?.places === plan?.places && last.plan?.hours === plan?.hours)
      last.to = month;
    else list.push({ from: month, to: month, plan });
  });
  return list;
}

/** Minutes of a month as hours a week, over its days so far. */
export function weekOf(minutes: number | null, month: string, today: string) {
  if (minutes === null) return null;
  const end = new Date(Date.parse(`${monthOn(month, 1)}T00:00:00Z`) - 86_400_000)
    .toISOString()
    .slice(0, 10);
  const days = Number((today < end ? today : end).slice(8));
  return Math.round((minutes / 60 / days) * 7);
}
