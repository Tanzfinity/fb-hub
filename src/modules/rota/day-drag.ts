import type { RotaShift } from "./data";
import type { ServerOp } from "./draft";

/**
 * Dragging a shift on the Day view (owner, 15/12/2026): the move is snapped to 15 minutes and
 * applied in real time, so the shift keeps its true length across midnight and on the days the
 * clocks change. Nothing is saved here: the moves become `update` ops for reviewRotaChanges.
 */
export const SNAP_MINUTES = 15;

export const snap = (minutes: number) => Math.round(minutes / SNAP_MINUTES) * SNAP_MINUTES || 0;

/** A time of day ("HH:MM" or "HH:MM:SS") moved by whole minutes, wrapping past midnight. */
function moveTime(value: string, minutes: number): string {
  const [h, m] = value.split(":").map(Number);
  const total = (((h * 60 + m + minutes) % 1440) + 1440) % 1440;
  const out = `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  return value.length > 5 ? `${out}${value.slice(5)}` : out;
}

export function moveShift(
  shift: Pick<RotaShift, "starts_at" | "ends_at" | "break_start">,
  deltaMinutes: number,
): { starts_at: string; ends_at: string; break_start: string | null } {
  const delta = snap(deltaMinutes);
  const ms = delta * 60_000;
  return {
    starts_at: new Date(Date.parse(shift.starts_at) + ms).toISOString(),
    ends_at: new Date(Date.parse(shift.ends_at) + ms).toISOString(),
    break_start: shift.break_start ? moveTime(shift.break_start, delta) : null,
  };
}

export function toUpdateOp(
  shift: RotaShift,
  moved: ReturnType<typeof moveShift>,
  membershipId: string | null,
): ServerOp {
  return {
    op: "update",
    id: shift.id,
    membership_id: membershipId,
    department_id: shift.department_id,
    starts_at: moved.starts_at,
    ends_at: moved.ends_at,
    break_minutes: shift.break_minutes,
    break_start: moved.break_start,
    role_label: shift.role_label,
    notes: shift.notes,
    is_training: shift.is_training,
    required_skill_id: shift.required_skill_id,
  };
}

/**
 * The row a dragged bar is dropped on, from everything under the pointer (topmost first). The bar
 * itself is on top and still sits in the row it came from, so it and its words are passed over.
 */
export function rowUnder(stack: readonly Element[], bar: Element): HTMLElement | null {
  for (const el of stack) {
    const row = bar.contains(el) ? null : el.closest<HTMLElement>("[data-day-track]");
    if (row) return row;
  }
  return null;
}

/** Only a manager's own departments, never a locked week or a cancelled shift. */
export function canDrag(
  shift: Pick<RotaShift, "department_id" | "status">,
  scope: { locked: boolean; plannable: Set<string | null>; allDepartments: boolean },
): boolean {
  if (scope.locked || shift.status === "cancelled") return false;
  return scope.allDepartments || scope.plannable.has(shift.department_id);
}
