import { addDays, isoToLondonLocal } from "@/core/time";

/** A checklist template as the reports read it. */
export type DueTemplate = {
  id: string;
  location_id: string | null;
  frequency: string;
  weekdays: number[] | null;
  due_time: string | null;
  current_version_id: string | null;
  created_at: string;
  archived_at: string | null;
};

export type ChecklistDue = {
  day: string;
  templateId: string;
  locationId: string;
  dueTime: string | null;
};

/** ISO weekday, Monday 1 to Sunday 7. */
function isoWeekday(day: string): number {
  const d = new Date(`${day}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

/**
 * Scheduled checklists due each day of the period at each property, by the current schedule:
 * daily and weekly checklists with a published version, from the day they were created until
 * the day they were archived (the same rule as report_operations).
 */
export function checklistsDue(
  templates: DueTemplate[],
  locationIds: string[],
  from: string,
  to: string,
): ChecklistDue[] {
  const out: ChecklistDue[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const wd = isoWeekday(day);
    for (const t of templates) {
      if (!t.current_version_id || (t.frequency !== "daily" && t.frequency !== "weekly")) continue;
      if (!(t.weekdays ?? []).includes(wd)) continue;
      if (isoToLondonLocal(t.created_at).slice(0, 10) > day) continue;
      if (t.archived_at && isoToLondonLocal(t.archived_at).slice(0, 10) <= day) continue;
      for (const loc of locationIds) {
        if (t.location_id && t.location_id !== loc) continue;
        out.push({ day, templateId: t.id, locationId: loc, dueTime: t.due_time });
      }
    }
  }
  return out;
}

export type ChecklistOutcome = "onTime" | "late" | "missed" | "notDue";

/**
 * How a due checklist went. Times are London local "YYYY-MM-DDTHH:MM". Today's checklists
 * count as missed only once their due time has passed, so a morning report does not mark
 * down work that is not yet due.
 */
export function checklistOutcome(
  day: string,
  dueTime: string | null,
  completedLocal: string | null,
  nowLocal: string,
): ChecklistOutcome {
  const dueAt = dueTime ? `${day}T${dueTime.slice(0, 5)}` : null;
  if (completedLocal) return !dueAt || completedLocal <= dueAt ? "onTime" : "late";
  const today = nowLocal.slice(0, 10);
  if (day < today || (dueAt && nowLocal >= dueAt)) return "missed";
  return "notDue";
}

export type Period = { start: string; end: string };

function periodStart(frequency: string, day: string): string {
  if (frequency === "weekly") return addDays(day, 1 - isoWeekday(day));
  if (frequency === "monthly") return `${day.slice(0, 8)}01`;
  return day;
}

function periodEnd(frequency: string, start: string): string {
  if (frequency === "weekly") return addDays(start, 6);
  if (frequency === "monthly") {
    const [y, m] = start.split("-").map(Number) as [number, number];
    return addDays(`${m === 12 ? y + 1 : y}-${String((m % 12) + 1).padStart(2, "0")}-01`, -1);
  }
  return start;
}

/**
 * Cleaning periods (day, Monday-to-Sunday week or calendar month, as private.fs_period_start)
 * that overlap the report period and end on or after the task's start date.
 */
export function cleaningPeriods(
  frequency: string,
  startsOn: string,
  from: string,
  to: string,
): Period[] {
  const out: Period[] = [];
  for (let start = periodStart(frequency, from); start <= to;) {
    const end = periodEnd(frequency, start);
    if (end >= startsOn) out.push({ start, end });
    start = addDays(end, 1);
  }
  return out;
}

export type CleaningOutcome = "done" | "late" | "missed" | "due";

/** A cleaning period's result: signed off (late or not), missed once it has ended, else due. */
export function cleaningOutcome(
  signoff: { late: boolean } | null,
  periodEnd: string,
  today: string,
): CleaningOutcome {
  if (signoff) return signoff.late ? "late" : "done";
  return periodEnd < today ? "missed" : "due";
}
