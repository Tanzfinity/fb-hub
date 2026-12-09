import { addDays, londonLocalToIso } from "@/core/time";
import type { ServerOp } from "./draft";

const SHIFT_HOURS = 4;
const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Where on a day timeline the manager clicked (0–1 across the track) as a
 * start time: rounded down to the half hour, inside the track, and early
 * enough for the default 4-hour shift to end by the track's last hour.
 */
export function snapStart(fraction: number, fromHour: number, toHour: number): string {
  const latest = Math.max(fromHour, toHour - SHIFT_HOURS) * 60;
  const at = fromHour * 60 + Math.max(0, fraction) * (toHour - fromHour) * 60;
  const mins = Math.min(latest, Math.floor(at / 30) * 30);
  return `${pad(Math.floor(mins / 60) % 24)}:${pad(mins % 60)}`;
}

/** One new shift as a draft change; an end at or before the start is the next morning. */
export function insertChange(input: {
  ref: string;
  locationId: string;
  membershipId: string | null;
  day: string;
  start: string;
  end: string;
  breakMinutes: number;
  departmentId: string | null;
}): ServerOp {
  const endDay = input.end <= input.start ? addDays(input.day, 1) : input.day;
  return {
    op: "insert",
    ref: input.ref,
    location_id: input.locationId,
    membership_id: input.membershipId,
    department_id: input.departmentId,
    starts_at: londonLocalToIso(`${input.day}T${input.start}`) ?? "",
    ends_at: londonLocalToIso(`${endDay}T${input.end}`) ?? "",
    break_minutes: input.breakMinutes,
    break_start: null,
    role_label: null,
    notes: null,
    is_training: false,
    required_skill_id: null,
  };
}
