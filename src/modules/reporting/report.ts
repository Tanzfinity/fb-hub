import { addDays } from "@/core/time";

export const PERIODS = [7, 30, 90] as const;
export type Period = (typeof PERIODS)[number];

export function parsePeriod(value: unknown): Period {
  const n = Number(value);
  return (PERIODS as readonly number[]).includes(n) ? (n as Period) : 7;
}

/** Inclusive local dates for "the last N days" ending today. */
export function periodRange(period: Period, today: string) {
  return { from: addDays(today, -(period - 1)), to: today };
}

export type Report = {
  from: string;
  to: string;
  today: string;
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
          if (/^[=+\-@]/.test(s)) s = `'${s}`;
          return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        })
        .join(","),
    )
    .join("\r\n");
}
