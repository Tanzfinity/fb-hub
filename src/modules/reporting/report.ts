import { addDays } from "@/core/time";

export const PERIODS = [7, 30, 90] as const;
export type Preset = (typeof PERIODS)[number];
/** Calendar presets used by the report screens (owner-approved mockup, 10/12/2026). */
export const CALENDAR = ["week", "lastWeek", "month", "lastMonth"] as const;
export type Calendar = (typeof CALENDAR)[number];
/** A preset number of days, a calendar week or month, everything since the start, or chosen dates. */
export type Period = Preset | Calendar | "all" | "custom";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Works out the report period from the URL. `since` is the day the business
 * started using Taventra Hub; nothing earlier is offered or reported.
 */
export function resolvePeriod(
  input: { period?: unknown; from?: unknown; to?: unknown },
  today: string,
  since: string,
  fallback: Period = 7,
): { period: Period; from: string; to: string } {
  const clamp = (d: string) => (d < since ? since : d > today ? today : d);
  if (input.period === "all") return { period: "all", from: since, to: today };
  const asked = (CALENDAR as readonly unknown[]).includes(input.period)
    ? (input.period as Calendar)
    : input.period === undefined && (CALENDAR as readonly unknown[]).includes(fallback)
      ? (fallback as Calendar)
      : null;
  if (asked) {
    const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
    const monday = addDays(today, -weekday);
    const first = `${today.slice(0, 8)}01`;
    const range: Record<Calendar, [string, string]> = {
      week: [monday, today],
      lastWeek: [addDays(monday, -7), addDays(monday, -1)],
      month: [first, today],
      lastMonth: [`${addDays(first, -1).slice(0, 8)}01`, addDays(first, -1)],
    };
    const [f, t] = range[asked];
    const to = clamp(t);
    return { period: asked, from: clamp(f) > to ? to : clamp(f), to };
  }
  if (input.period === "custom" && typeof input.from === "string" && typeof input.to === "string") {
    if (DATE.test(input.from) && DATE.test(input.to)) {
      let from = clamp(input.from);
      let to = clamp(input.to);
      if (from > to) [from, to] = [to, from];
      return { period: "custom", from, to };
    }
  }
  const n = Number(input.period ?? fallback);
  const preset = ((PERIODS as readonly number[]).includes(n) ? n : 7) as Preset;
  return { period: preset, from: clamp(addDays(today, -(preset - 1))), to: today };
}

export type Bucket = { start: string; end: string; due: number; completed: number };
export type Granularity = "day" | "week" | "month";

/**
 * Groups the daily series so a long period stays readable: days up to ~3 months,
 * weeks (starting Monday) up to two years, then calendar months.
 */
export function bucketDays(days: { date: string; due: number; completed: number }[]): {
  granularity: Granularity;
  buckets: Bucket[];
} {
  const granularity: Granularity =
    days.length <= 92 ? "day" : days.length <= 730 ? "week" : "month";
  const keyOf = (date: string) => {
    if (granularity === "day") return date;
    if (granularity === "month") return `${date.slice(0, 7)}-01`;
    const dow = new Date(`${date}T12:00:00Z`).getUTCDay(); // 0 = Sunday
    return addDays(date, -((dow + 6) % 7));
  };
  const map = new Map<string, Bucket>();
  for (const d of days) {
    const key = keyOf(d.date);
    const b = map.get(key) ?? { start: d.date, end: d.date, due: 0, completed: 0 };
    b.end = d.date;
    b.due += d.due;
    b.completed += d.completed;
    map.set(key, b);
  }
  return { granularity, buckets: [...map.values()] };
}

export type Report = {
  from: string;
  to: string;
  today: string;
  since: string;
  checklists: {
    due: number;
    completed: number;
    on_time: number;
    daily: { date: string; due: number; completed: number }[];
    most_missed: { name: string; missed: number; due: number }[];
  };
  temperatures: { readings: number; out_of_range: number };
  corrective_actions: {
    opened: number;
    resolved: number;
    open_now: number;
    median_hours_to_resolve: number | null;
  };
  tasks: {
    created: number;
    completed: number;
    completed_on_time: number;
    completed_with_due: number;
    overdue_now: number;
  };
  issues: {
    reported: number;
    resolved: number;
    open_now: number;
    median_hours_to_resolve: number | null;
    by_kind: Record<string, number>;
    by_severity: Record<string, number>;
  };
  handovers: {
    submitted: number;
    acknowledged: number;
    median_minutes_to_acknowledge: number | null;
  };
  briefings: { published: number; acknowledgements: number };
};

/** Whole-number percentage, or null when there is nothing to measure. */
export function percent(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}

/** RFC 4180 CSV: quotes fields that need it and neutralises spreadsheet formulas. */
export function toCsv(rows: (string | number | null)[][]): string {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          let s = cell === null ? "" : String(cell);
          if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
          return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        })
        .join(","),
    )
    .join("\r\n");
}
