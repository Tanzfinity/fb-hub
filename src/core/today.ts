/**
 * Pure helpers for the Today screen (one property's day). No database access,
 * so they can be unit-tested.
 */

/** ISO weekday (Monday 1 … Sunday 7) of a YYYY-MM-DD date. */
export function isoWeekday(date: string): number {
  const d = new Date(`${date}T12:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

export type CountSummary = { done: number; total: number; problem: number };

/** Temperatures: equipment with at least one reading today, and readings out of range. */
export function temperatureSummary(
  equipmentIds: string[],
  logs: { equipment_id: string; in_range: boolean }[],
): CountSummary {
  const logged = new Set(logs.map((l) => l.equipment_id));
  return {
    done: equipmentIds.filter((id) => logged.has(id)).length,
    total: equipmentIds.length,
    problem: logs.filter((l) => !l.in_range).length,
  };
}

/** Which department a piece of equipment belongs to (`fs_equipment_departments`). */
export type EquipmentHome = {
  equipment_id: string;
  department_id: string;
  department_kind: string;
};

/**
 * Equipment and its readings without those `elsewhere` says belong to another department.
 * Equipment with no department is everyone's, so it always stays.
 */
export function withoutElsewhere<E extends { id: string }, L extends { equipment_id: string }>(
  equipment: E[],
  logs: L[],
  homes: EquipmentHome[],
  elsewhere: (h: EquipmentHome) => boolean,
) {
  const away = new Set(homes.filter(elsewhere).map((h) => h.equipment_id));
  const kept = equipment.filter((e) => !away.has(e.id));
  return {
    equipment: kept,
    logs: logs.filter((l) => !away.has(l.equipment_id)),
    /** How many are counted in another department. */
    left: equipment.length - kept.length,
  };
}

/** Cleaning due today: signed off (on time or late) against the total, and missed. */
export function cleaningSummary(rows: { status: string }[]): CountSummary {
  return {
    done: rows.filter((r) => r.status === "done" || r.status === "late").length,
    total: rows.length,
    problem: rows.filter((r) => r.status === "missed").length,
  };
}

/** Checklists: completed against the total, and overdue. */
export function checklistSummary(
  rows: { run_status: string | null; is_overdue: boolean }[],
): CountSummary {
  return {
    done: rows.filter((r) => r.run_status === "completed").length,
    total: rows.length,
    problem: rows.filter((r) => r.is_overdue).length,
  };
}

/** Paid hours of shifts, clipped to the day (minutes of break taken off). */
export function plannedHours(
  shifts: { starts_at: string; ends_at: string; break_minutes: number }[],
  dayStartIso: string,
  dayEndIso: string,
): number {
  const a = Date.parse(dayStartIso);
  const b = Date.parse(dayEndIso);
  let minutes = 0;
  for (const s of shifts) {
    const start = Math.max(a, Date.parse(s.starts_at));
    const end = Math.min(b, Date.parse(s.ends_at));
    if (end <= start) continue;
    const full = (Date.parse(s.ends_at) - Date.parse(s.starts_at)) / 60_000;
    const share = full > 0 ? (end - start) / 60_000 / full : 0;
    minutes += Math.max(0, (end - start) / 60_000 - s.break_minutes * share);
  }
  return Math.round((minutes / 60) * 10) / 10;
}
