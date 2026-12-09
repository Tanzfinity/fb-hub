import { isoToLondonLocal } from "@/core/time";

/**
 * Working Time Regulations 1998 checks for a rota, as warnings for a manager to
 * review. They are not legal advice, and some rules have exceptions (for
 * example compensatory rest, or a 48-hour break per fortnight instead of 24
 * hours per week) that Taventra Hub cannot know about.
 */
export type WtShift = {
  id: string;
  membershipId: string;
  startsAt: string; // ISO
  endsAt: string; // ISO
  breakMinutes: number;
};

export type WtWarningKind =
  | "rest_between"
  | "break"
  | "weekly_rest"
  | "over_48_week"
  | "average_48"
  | "on_leave"
  | "unavailable";

export type WtWarning = {
  kind: WtWarningKind;
  membershipId: string;
  shiftId?: string;
  /** Hours or minutes relevant to the warning, for the message. */
  value?: number;
};

const H = 3600 * 1000;
export const DAILY_REST_HOURS = 11;
export const WEEKLY_REST_HOURS = 24;
export const BREAK_AFTER_HOURS = 6;
export const MIN_BREAK_MINUTES = 20;
export const WEEKLY_LIMIT_HOURS = 48;
export const REFERENCE_WEEKS = 17;

const ms = (iso: string) => new Date(iso).getTime();
/** Paid working hours: shift length minus unpaid break. */
export const workedHours = (s: Pick<WtShift, "startsAt" | "endsAt" | "breakMinutes">) =>
  Math.max(0, (ms(s.endsAt) - ms(s.startsAt)) / H - s.breakMinutes / 60);

/** London local date (YYYY-MM-DD), ISO weekday (1 = Monday) and minutes after midnight. */
export function londonParts(iso: string) {
  const local = isoToLondonLocal(iso); // YYYY-MM-DDTHH:mm
  const date = local.slice(0, 10);
  const weekday = ((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
  const minutes = Number(local.slice(11, 13)) * 60 + Number(local.slice(14, 16));
  return { date, weekday, minutes };
}

/** The working day a shift belongs to: the London date it starts on. */
export const workingDate = (iso: string) => londonParts(iso).date;

/**
 * Warnings for one week. `shifts` should include the people's shifts for the
 * previous 16 weeks as well (for the 17-week average and the rest before the
 * first shift); only shifts starting inside [weekStart, weekEnd) get warnings.
 */
export function workingTimeWarnings(input: {
  weekStartIso: string;
  weekEndIso: string;
  shifts: WtShift[];
  optedOut: ReadonlySet<string>;
  leave: { membershipId: string; startsOn: string; endsOn: string }[];
  unavailable: {
    membershipId: string;
    /** 1 = Monday; null for a one-off entry that covers every day from startsOn to endsOn. */
    weekday: number | null;
    startTime: string | null;
    endTime: string | null;
    /** Optional date range (YYYY-MM-DD) the entry applies to; open-ended if missing. */
    startsOn?: string | null;
    endsOn?: string | null;
  }[];
}): WtWarning[] {
  const weekStart = ms(input.weekStartIso);
  const weekEnd = ms(input.weekEndIso);
  const out: WtWarning[] = [];
  const byPerson = new Map<string, WtShift[]>();
  for (const s of input.shifts) {
    byPerson.set(s.membershipId, [...(byPerson.get(s.membershipId) ?? []), s]);
  }

  for (const [person, all] of byPerson) {
    const shifts = [...all].sort((a, b) => ms(a.startsAt) - ms(b.startsAt));
    const inWeek = shifts.filter((s) => ms(s.startsAt) >= weekStart && ms(s.startsAt) < weekEnd);
    if (inWeek.length === 0) continue;

    // Daily rest: 11 consecutive hours between working days. Shifts starting on
    // the same London date are one working day (a split shift), so the gap
    // between them is not daily rest; the first shift of each day is measured
    // from the latest finish of the days before.
    for (let i = 1; i < shifts.length; i++) {
      const cur = shifts[i];
      if (ms(cur.startsAt) < weekStart || ms(cur.startsAt) >= weekEnd) continue;
      const day = workingDate(cur.startsAt);
      if (workingDate(shifts[i - 1].startsAt) === day) continue;
      const lastEnd = Math.max(
        ...shifts
          .slice(0, i)
          .filter((s) => workingDate(s.startsAt) < day)
          .map((s) => ms(s.endsAt)),
      );
      const gap = (ms(cur.startsAt) - lastEnd) / H;
      if (gap < DAILY_REST_HOURS) {
        out.push({
          kind: "rest_between",
          membershipId: person,
          shiftId: cur.id,
          value: Math.round(gap * 10) / 10,
        });
      }
    }

    // Rest break: 20 minutes when working more than 6 hours.
    for (const s of inWeek) {
      const span = (ms(s.endsAt) - ms(s.startsAt)) / H;
      if (span > BREAK_AFTER_HOURS && s.breakMinutes < MIN_BREAK_MINUTES) {
        out.push({ kind: "break", membershipId: person, shiftId: s.id, value: s.breakMinutes });
      }
    }

    // Weekly rest: an uninterrupted 24 hours in the week.
    let longest = 0;
    let cursor = weekStart;
    for (const s of shifts) {
      if (ms(s.endsAt) <= weekStart || ms(s.startsAt) >= weekEnd) continue;
      longest = Math.max(longest, ms(s.startsAt) - cursor);
      cursor = Math.max(cursor, ms(s.endsAt));
    }
    longest = Math.max(longest, weekEnd - cursor);
    if (longest / H < WEEKLY_REST_HOURS) {
      out.push({
        kind: "weekly_rest",
        membershipId: person,
        value: Math.round((longest / H) * 10) / 10,
      });
    }

    if (!input.optedOut.has(person)) {
      const weekHours = inWeek.reduce((sum, s) => sum + workedHours(s), 0);
      if (weekHours > WEEKLY_LIMIT_HOURS) {
        out.push({
          kind: "over_48_week",
          membershipId: person,
          value: Math.round(weekHours * 10) / 10,
        });
      }
      const refStart = weekEnd - REFERENCE_WEEKS * 7 * 24 * H;
      const refHours = shifts
        .filter((s) => ms(s.startsAt) >= refStart && ms(s.startsAt) < weekEnd)
        .reduce((sum, s) => sum + workedHours(s), 0);
      const average = refHours / REFERENCE_WEEKS;
      if (average > WEEKLY_LIMIT_HOURS) {
        out.push({
          kind: "average_48",
          membershipId: person,
          value: Math.round(average * 10) / 10,
        });
      }
    }

    for (const s of inWeek) {
      const { date, weekday, minutes } = londonParts(s.startsAt);
      const end = londonParts(s.endsAt);
      const endMinutes = end.date === date ? end.minutes : 24 * 60;
      if (
        input.leave.some((l) => l.membershipId === person && l.startsOn <= date && date <= l.endsOn)
      ) {
        out.push({ kind: "on_leave", membershipId: person, shiftId: s.id });
      }
      const clash = input.unavailable.some((u) => {
        if (u.membershipId !== person || (u.weekday !== null && u.weekday !== weekday))
          return false;
        if ((u.startsOn && date < u.startsOn) || (u.endsOn && date > u.endsOn)) return false;
        if (!u.startTime || !u.endTime) return true;
        const from = Number(u.startTime.slice(0, 2)) * 60 + Number(u.startTime.slice(3, 5));
        const to = Number(u.endTime.slice(0, 2)) * 60 + Number(u.endTime.slice(3, 5));
        return minutes < to && endMinutes > from;
      });
      if (clash) out.push({ kind: "unavailable", membershipId: person, shiftId: s.id });
    }
  }
  return out;
}
