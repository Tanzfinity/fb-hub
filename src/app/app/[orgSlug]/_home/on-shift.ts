import { isoToLondonLocal } from "@/core/time";
import { shiftStatus } from "@/modules/rota/shift-status";
import type { ShiftsToday } from "../_dashboard/data";

export type ShiftLine = { id: string; membershipId: string; role: string | null; times: string };

/**
 * Who is on shift now and who has finished today, one line per person, counted the same way as the
 * "On shift now" figure (`shiftCounts`). Now: by start time. Finished: by finish time. Pure.
 */
export function onShiftLines(data: ShiftsToday): { now: ShiftLine[]; finished: ShiftLine[] } {
  const hhmm = (iso: string) => isoToLondonLocal(iso).slice(11, 16);
  const on = new Map<string, ShiftLine>();
  const done = new Map<string, ShiftLine>();
  for (const s of [...data.shifts].sort((a, b) => a.starts_at.localeCompare(b.starts_at))) {
    if (!s.membership_id) continue;
    const entry = data.entries.find(
      (e) => e.shift_id === s.id || (!e.shift_id && e.membership_id === s.membership_id),
    );
    const status = shiftStatus(s, {
      now: data.now,
      timeOn: data.timeOn,
      onLeave: data.onLeave.has(s.membership_id),
      entry,
      breakOpen: !!entry && data.openBreaks.has(entry.id),
    });
    const line: ShiftLine = {
      id: s.id,
      membershipId: s.membership_id,
      role: s.role_label ?? null,
      times: `${hhmm(s.starts_at)}–${hhmm(s.ends_at)}`,
    };
    if (status === "working" || status === "break" || status === "notIn")
      on.set(s.membership_id, on.get(s.membership_id) ?? line);
    else if (status === "done") done.set(s.membership_id, line);
  }
  for (const id of on.keys()) done.delete(id);
  return { now: [...on.values()], finished: [...done.values()] };
}
