import { addDays, formatDate } from "@/core/time";
import type { Section } from "@/lib/report-file/model";

/**
 * Sections for the Workforce and Labour cost downloads (Reports Part B, 10/12/2026).
 * Pure: the route loads the rows with the person's own access, these only lay them out.
 * The workforce sections never carry pay; pay lives only in the labour cost sections,
 * which the route serves to pay.manage with a two-step session.
 */

type T = (key: string) => string;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The workforce reports period from ?from=&to=: the last 28 days by default, swapped if
 * reversed, and at most 92 days (`clamped` says the start was moved). Page and downloads share it.
 */
export function workforcePeriod(
  sp: { from?: string | string[]; to?: string | string[] },
  today: string,
): { from: string; to: string; clamped: boolean } {
  let to = typeof sp.to === "string" && DATE.test(sp.to) ? sp.to : today;
  let from = typeof sp.from === "string" && DATE.test(sp.from) ? sp.from : addDays(to, -27);
  if (from > to) [from, to] = [to, from];
  const clamped = from < addDays(to, -92);
  if (clamped) from = addDays(to, -92);
  return { from, to, clamped };
}
const h = (minutes: number) => Math.round((minutes / 60) * 100) / 100;

export type AttendanceRow = {
  membership_id: string;
  full_name: string;
  shifts: number;
  late_count: number;
  late_minutes: number;
  early_count: number;
  no_shows: number;
  /** Null for somebody from another property: their leave is their own manager's. */
  recorded_absences: number | null;
};
export type OvertimeRow = {
  membership_id: string;
  full_name: string;
  week_start: string;
  worked_minutes: number;
  contracted_hours: number | null;
};
export type TrainingRow = {
  full_name: string;
  department_id: string | null;
  work_date: string;
  rota_minutes: number;
  worked_minutes: number | null;
};

export function workforceSections(input: {
  access: { attendance: boolean; training: boolean };
  attendance: AttendanceRow[];
  overtime: OvertimeRow[];
  training: TrainingRow[];
  departments: Map<string, string>;
  t: T;
}): Section[] {
  const { access, t } = input;
  const out: Section[] = [];
  if (access.attendance) {
    out.push({
      heading: t("attendance"),
      empty: t("none"),
      columns: [
        { label: t("person"), width: 2.5 },
        { label: t("shifts"), kind: "number" },
        { label: t("late"), kind: "number" },
        { label: t("lateMinutes"), kind: "number" },
        { label: t("early"), kind: "number" },
        { label: t("noShows"), kind: "number" },
        { label: t("absences"), kind: "number" },
      ],
      rows: input.attendance.map((r) => [
        r.full_name,
        r.shifts,
        r.late_count,
        r.late_minutes,
        r.early_count,
        r.no_shows,
        r.recorded_absences,
      ]),
    });
    out.push({
      heading: t("overtime"),
      empty: t("none"),
      columns: [
        { label: t("person"), width: 2.5 },
        { label: t("weekOf") },
        { label: t("worked"), kind: "number" },
        { label: t("contracted"), kind: "number" },
        { label: t("over"), kind: "number" },
      ],
      rows: input.overtime
        .filter((r) => r.contracted_hours !== null && r.worked_minutes > r.contracted_hours * 60)
        .map((r) => [
          r.full_name,
          formatDate(r.week_start),
          h(r.worked_minutes),
          Number(r.contracted_hours),
          h(r.worked_minutes - Number(r.contracted_hours) * 60),
        ]),
    });
  }
  if (access.training) {
    out.push({
      heading: t("training"),
      empty: t("none"),
      columns: [
        { label: t("date") },
        { label: t("person"), width: 2.5 },
        { label: t("department"), width: 2 },
        { label: t("rotaHours"), kind: "number" },
        { label: t("clockedHours"), kind: "number" },
      ],
      rows: input.training.map((r) => [
        formatDate(r.work_date),
        r.full_name,
        r.department_id ? (input.departments.get(r.department_id) ?? "") : "",
        h(r.rota_minutes),
        r.worked_minutes === null ? null : h(r.worked_minutes),
      ]),
    });
  }
  return out;
}

export type CostRow = {
  location_id: string;
  department_id: string | null;
  worked_minutes: number;
  cost_pence: number;
  uncosted_entries: number;
  training_minutes: number;
  training_pence: number;
};
export type RateChangeRow = {
  full_name: string;
  pay_type: string;
  amount_pence: number;
  previous_pence: number | null;
  effective_from: string;
  note: string | null;
};

export function labourCostSections(input: {
  cost: CostRow[];
  changes: RateChangeRow[];
  places: Map<string, string>;
  departments: Map<string, string>;
  t: T;
}): Section[] {
  const { t } = input;
  return [
    {
      heading: t("costTitle"),
      empty: t("none"),
      columns: [
        { label: t("property"), width: 2 },
        { label: t("department"), width: 2 },
        { label: t("hours"), kind: "number" },
        { label: t("cost"), kind: "pence" },
        { label: t("trainingHours"), kind: "number" },
        { label: t("trainingCost"), kind: "pence" },
        { label: t("uncosted"), kind: "number" },
      ],
      rows: input.cost.map((r) => [
        input.places.get(r.location_id) ?? "",
        r.department_id ? (input.departments.get(r.department_id) ?? "") : t("noDepartment"),
        h(r.worked_minutes),
        Number(r.cost_pence),
        h(r.training_minutes),
        Number(r.training_pence),
        r.uncosted_entries,
      ]),
    },
    {
      heading: t("changesTitle"),
      empty: t("none"),
      columns: [
        { label: t("person"), width: 2 },
        { label: t("payType") },
        { label: t("previous"), kind: "pence" },
        { label: t("newRate"), kind: "pence" },
        { label: t("effective") },
        { label: t("note"), width: 2 },
      ],
      rows: input.changes.map((r) => [
        r.full_name,
        t(r.pay_type),
        r.previous_pence,
        r.amount_pence,
        formatDate(r.effective_from),
        r.note ?? "",
      ]),
    },
  ];
}
