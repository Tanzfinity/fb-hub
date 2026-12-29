import { isoToLondonLocal } from "@/core/time";

/**
 * Timesheet calculations: paid time from clock times and breaks, and how each
 * entry compares with the rota. Pure functions, so they can be unit-tested.
 */

export const LATE_GRACE_MINUTES = 5;
export const EARLY_GRACE_MINUTES = 5;
/** A break longer than the rota's planned break by more than this is flagged (owner, 10/12/2026). */
export const BREAK_GRACE_MINUTES = 5;
export const NO_SHOW_AFTER_MINUTES = 15;

const ms = (iso: string) => new Date(iso).getTime();
const minutesBetween = (a: string, b: string) => Math.round((ms(b) - ms(a)) / 60000);

export type Entry = {
  id: string;
  membershipId: string;
  shiftId: string | null;
  clockInAt: string;
  clockOutAt: string | null;
  breakMinutesOverride: number | null;
  inOutside: boolean;
  outOutside: boolean;
  inDistanceM: number | null;
  status: string;
  /** They clocked in again without ever clocking out of this one (kept once it is finished). */
  noClockOut?: boolean;
};
export type Break = { entryId: string; startedAt: string; endedAt: string | null };
export type Shift = {
  id: string;
  membershipId: string | null;
  startsAt: string;
  endsAt: string;
  breakMinutes: number;
};

/** Nobody clocked out of it and nobody will: a manager has to add the finish time. Not paid until then. */
export function missedClockOut(
  entry: Pick<Entry, "clockInAt" | "clockOutAt" | "noClockOut">,
  nowIso: string,
): boolean {
  return (
    !entry.clockOutAt &&
    (Boolean(entry.noClockOut) || minutesBetween(entry.clockInAt, nowIso) > 24 * 60)
  );
}

/**
 * Minutes of break taken for an entry (a manager's figure wins). Open breaks count up to `now`,
 * unless the clock-out was missed: when that break ended is not known.
 */
export function breakMinutes(entry: Entry, breaks: Break[], nowIso: string): number {
  if (entry.breakMinutesOverride !== null) return entry.breakMinutesOverride;
  const missed = missedClockOut(entry, nowIso);
  return breaks
    .filter((b) => b.entryId === entry.id && (b.endedAt || !missed))
    .reduce((sum, b) => sum + Math.max(0, minutesBetween(b.startedAt, b.endedAt ?? nowIso)), 0);
}

/** Paid minutes: clocked time minus breaks (a running entry counts up to `now`; a missed clock-out is 0). */
export function paidMinutes(entry: Entry, breaks: Break[], nowIso: string): number {
  if (missedClockOut(entry, nowIso)) return 0;
  const total = minutesBetween(entry.clockInAt, entry.clockOutAt ?? nowIso);
  return Math.max(0, total - breakMinutes(entry, breaks, nowIso));
}

export type Flag =
  | { kind: "late"; minutes: number }
  | { kind: "early"; minutes: number }
  | { kind: "overtime"; minutes: number }
  | { kind: "missed_break"; minutes: number }
  | { kind: "long_break"; minutes: number }
  | { kind: "outside"; metres: number | null }
  | { kind: "not_clocked_out" }
  | { kind: "unplanned" };

/** What a manager should look at for one entry, compared with its shift (if any). */
export function entryFlags(
  entry: Entry,
  breaks: Break[],
  shift: Shift | undefined,
  nowIso: string,
): Flag[] {
  const flags: Flag[] = [];
  if (shift) {
    const late = minutesBetween(shift.startsAt, entry.clockInAt);
    if (late > LATE_GRACE_MINUTES) flags.push({ kind: "late", minutes: late });
    if (entry.clockOutAt) {
      const early = minutesBetween(entry.clockOutAt, shift.endsAt);
      if (early > EARLY_GRACE_MINUTES) flags.push({ kind: "early", minutes: early });
      const over = minutesBetween(shift.endsAt, entry.clockOutAt);
      if (over > 15) flags.push({ kind: "overtime", minutes: over });
    }
  } else {
    flags.push({ kind: "unplanned" });
  }
  const worked = minutesBetween(entry.clockInAt, entry.clockOutAt ?? nowIso);
  const taken = breakMinutes(entry, breaks, nowIso);
  if (entry.clockOutAt && worked > 6 * 60 && taken < 20)
    flags.push({ kind: "missed_break", minutes: taken });
  if (shift && entry.clockOutAt && taken > shift.breakMinutes + BREAK_GRACE_MINUTES)
    flags.push({ kind: "long_break", minutes: taken - shift.breakMinutes });
  if (entry.inOutside || entry.outOutside)
    flags.push({ kind: "outside", metres: entry.inDistanceM });
  if (!entry.clockOutAt && (entry.noClockOut || minutesBetween(entry.clockInAt, nowIso) > 16 * 60))
    flags.push({ kind: "not_clocked_out" });
  return flags;
}

/**
 * Published shifts that have started (by more than the grace period) with nobody clocked in,
 * leaving out people with approved leave or a recorded absence on the shift's (London) date.
 */
export function noShows(
  shifts: Shift[],
  entries: Entry[],
  nowIso: string,
  leave: { membershipId: string; startsOn: string; endsOn: string }[] = [],
): Shift[] {
  const matched = new Set(entries.map((e) => e.shiftId).filter(Boolean));
  const away = (s: Shift) => {
    const day = isoToLondonLocal(s.startsAt).slice(0, 10);
    return leave.some(
      (l) => l.membershipId === s.membershipId && l.startsOn <= day && day <= l.endsOn,
    );
  };
  return shifts.filter(
    (s) =>
      s.membershipId &&
      !matched.has(s.id) &&
      !away(s) &&
      minutesBetween(s.startsAt, nowIso) > NO_SHOW_AFTER_MINUTES &&
      // Someone may have clocked in without being matched (e.g. very early): look for overlap.
      !entries.some(
        (e) =>
          e.membershipId === s.membershipId &&
          ms(e.clockInAt) < ms(s.endsAt) &&
          (missedClockOut(e, nowIso)
            ? ms(e.clockInAt) >= ms(s.startsAt)
            : ms(e.clockOutAt ?? nowIso) > ms(s.startsAt)),
      ),
  );
}

/**
 * What a manager is offered for a shift nobody clocked in for: only what the database will accept.
 * Nothing while the shift is still on, for the manager's own shift, or for somebody they do not
 * manage. `canAdd`: finished shifts whose time they may add (rota_timesheet_candidates);
 * `canRecordFor`: people whose absence they may record.
 */
export function noShowActions(
  s: Shift,
  who: {
    nowIso: string;
    me: string;
    canAdd: ReadonlySet<string>;
    canRecordFor: ReadonlySet<string>;
  },
): { worked: boolean; absence: boolean } {
  if (!s.membershipId || s.membershipId === who.me || ms(s.endsAt) > ms(who.nowIso))
    return { worked: false, absence: false };
  return { worked: who.canAdd.has(s.id), absence: who.canRecordFor.has(s.membershipId) };
}

/** Scheduled paid minutes for a shift. */
export const scheduledMinutes = (s: Shift) =>
  Math.max(0, minutesBetween(s.startsAt, s.endsAt) - s.breakMinutes);

/** 450 → "7 h 30 min"; used in places where decimals would confuse. */
export function hm(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return { h, m };
}
