/**
 * Where someone on today's rota is right now. Shared by the "Working today" card and the
 * overview's key figures so both count people the same way. Pure (no database).
 */
export type ShiftStatus = "working" | "notIn" | "break" | "later" | "leave" | "done";

export function shiftStatus(
  shift: { id: string; membership_id: string | null; starts_at: string; ends_at: string },
  ctx: {
    /** ISO timestamp for "now". */
    now: string;
    /** Time & attendance is on and the viewer may see the team's clocking (time.manage). */
    timeOn: boolean;
    /** The person has approved leave today. */
    onLeave: boolean;
    /** Their time entry for this shift, if any. */
    entry?: { clock_in_at: string; clock_out_at: string | null; id: string };
    /** That entry has a break running. */
    breakOpen: boolean;
  },
): ShiftStatus {
  if (shift.membership_id && ctx.onLeave) return "leave";
  const e = ctx.timeOn && shift.membership_id ? ctx.entry : undefined;
  if (e) {
    if (e.clock_out_at) return "done";
    if (ctx.breakOpen) return "break";
    return "working";
  }
  if (shift.starts_at > ctx.now) return "later";
  if (shift.ends_at <= ctx.now) return "done";
  if (ctx.timeOn && shift.membership_id) return "notIn";
  return "working";
}
