import { addDays } from "@/core/time";
import {
  DAILY_REST_HOURS,
  WEEKLY_LIMIT_HOURS,
  londonParts,
  workedHours,
  type WtShift,
} from "./working-time";

/**
 * Rota planning helpers: staffing cover against the levels a manager sets,
 * who is free for a shift (and who to suggest), and annual leave balances.
 * Pure functions, so they can be unit-tested.
 */

const H = 3600 * 1000;
const ms = (iso: string) => new Date(iso).getTime();
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

export type Requirement = {
  id: string;
  weekday: number; // 1 = Monday
  startTime: string; // HH:mm[:ss]
  endTime: string;
  headcount: number;
  departmentId: string | null;
  roleLabel: string | null;
};

export type PlanShift = WtShift & {
  membershipId: string; // "" for an open shift
  departmentId: string | null;
  roleLabel: string | null;
};

export type Cover = {
  requirement: Requirement;
  date: string;
  /** People on shift for the whole period (open shifts are not counted). */
  scheduled: number;
  /** Open shifts that would cover it if filled. */
  open: number;
};

/**
 * For each day of the week and each staffing level that applies to it, how many
 * people are rostered for the whole period. A level for a department or role
 * only counts shifts for that department or role (role matched ignoring case).
 */
export function coverage(
  days: string[],
  requirements: Requirement[],
  shifts: PlanShift[],
): Cover[] {
  const out: Cover[] = [];
  for (const date of days) {
    const weekday = ((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
    for (const r of requirements.filter((x) => x.weekday === weekday)) {
      const from = minutesOf(r.startTime);
      const to = minutesOf(r.endTime);
      let scheduled = 0;
      let open = 0;
      for (const s of shifts) {
        if (r.departmentId && s.departmentId !== r.departmentId) continue;
        if (
          r.roleLabel &&
          (s.roleLabel ?? "").trim().toLowerCase() !== r.roleLabel.trim().toLowerCase()
        )
          continue;
        const start = londonParts(s.startsAt);
        const end = londonParts(s.endsAt);
        // Minutes on this date covered by the shift (a shift from the day before can run into it).
        let a: number;
        let b: number;
        if (start.date === date) {
          a = start.minutes;
          b = end.date === date ? end.minutes : 24 * 60;
        } else if (end.date === date && start.date === addDays(date, -1)) {
          a = 0;
          b = end.minutes;
        } else continue;
        if (a <= from && b >= to) {
          if (s.membershipId) scheduled++;
          else open++;
        }
      }
      out.push({ requirement: r, date, scheduled, open });
    }
  }
  return out;
}

export type Busy = "shift" | "leave" | "unavailable" | "rest" | "hours";

export type Candidate = {
  membershipId: string;
  /** Reasons this person should not take the shift, most serious first. */
  blockers: Busy[];
  weekHours: number;
  contractedHours: number | null;
};

/**
 * How suitable each person is for a shift: whether they already work then, are
 * on approved leave, said they're unavailable, would get less than 11 hours'
 * rest, or would go over 48 hours that week (without an opt-out). Sorted with
 * free people first, then those furthest below their contracted hours, then
 * those with the fewest hours that week.
 */
export function rankCandidates(input: {
  shift: { id?: string; startsAt: string; endsAt: string; breakMinutes: number };
  people: string[];
  /** Everyone's shifts around that week (other than this one). */
  shifts: WtShift[];
  weekStartIso: string;
  weekEndIso: string;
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
  optedOut: ReadonlySet<string>;
  contracted: ReadonlyMap<string, number | null>;
}): Candidate[] {
  const start = ms(input.shift.startsAt);
  const end = ms(input.shift.endsAt);
  const day = londonParts(input.shift.startsAt);
  const endDay = londonParts(input.shift.endsAt);
  const endMinutes = endDay.date === day.date ? endDay.minutes : 24 * 60;
  const hours = workedHours(input.shift);
  const weekStart = ms(input.weekStartIso);
  const weekEnd = ms(input.weekEndIso);

  const list = input.people.map((person) => {
    const mine = input.shifts.filter((s) => s.membershipId === person && s.id !== input.shift.id);
    const blockers: Busy[] = [];
    if (mine.some((s) => ms(s.startsAt) < end && ms(s.endsAt) > start)) blockers.push("shift");
    if (
      input.leave.some(
        (l) => l.membershipId === person && l.startsOn <= day.date && day.date <= l.endsOn,
      )
    )
      blockers.push("leave");
    if (
      input.unavailable.some((u) => {
        if (u.membershipId !== person || (u.weekday !== null && u.weekday !== day.weekday))
          return false;
        if (!inRange(day.date, u.startsOn, u.endsOn)) return false;
        if (!u.startTime || !u.endTime) return true;
        return day.minutes < minutesOf(u.endTime) && endMinutes > minutesOf(u.startTime);
      })
    )
      blockers.push("unavailable");
    const tooClose = mine.some((s) => {
      const gapBefore = (start - ms(s.endsAt)) / H;
      const gapAfter = (ms(s.startsAt) - end) / H;
      return (
        (gapBefore >= 0 && gapBefore < DAILY_REST_HOURS) ||
        (gapAfter >= 0 && gapAfter < DAILY_REST_HOURS)
      );
    });
    if (tooClose) blockers.push("rest");
    const weekHours = mine
      .filter((s) => ms(s.startsAt) >= weekStart && ms(s.startsAt) < weekEnd)
      .reduce((sum, s) => sum + workedHours(s), 0);
    if (!input.optedOut.has(person) && weekHours + hours > WEEKLY_LIMIT_HOURS)
      blockers.push("hours");
    return {
      membershipId: person,
      blockers,
      weekHours: Math.round(weekHours * 10) / 10,
      contractedHours: input.contracted.get(person) ?? null,
    };
  });

  const shortfall = (c: Candidate) => (c.contractedHours ?? 0) - c.weekHours;
  return list.sort(
    (a, b) =>
      a.blockers.length - b.blockers.length ||
      shortfall(b) - shortfall(a) ||
      a.weekHours - b.weekHours,
  );
}

/** The leave year containing `today`, given the month it starts (1–12). */
export function leaveYear(today: string, startMonth: number) {
  const [y, m] = today.split("-").map(Number);
  const startYear = m >= startMonth ? y : y - 1;
  const from = `${startYear}-${String(startMonth).padStart(2, "0")}-01`;
  const to = addDays(`${startYear + 1}-${String(startMonth).padStart(2, "0")}-01`, -1);
  return { from, to };
}

/** Days of annual leave in a request that fall inside a period (every calendar day counts). */
export function daysInside(startsOn: string, endsOn: string, from: string, to: string) {
  const a = startsOn > from ? startsOn : from;
  const b = endsOn < to ? endsOn : to;
  if (b < a) return 0;
  return Math.round((ms(`${b}T12:00:00Z`) - ms(`${a}T12:00:00Z`)) / (24 * H)) + 1;
}

/**
 * Approved and requested annual leave in the leave year, and what is left.
 * Part-day leave (with a start and end time) counts as its hours divided by
 * the business's leave day hours (default 8), never more than a whole day.
 */
export function leaveBalance(input: {
  today: string;
  startMonth: number;
  entitlement: number;
  dayHours?: number;
  requests: {
    kind: string;
    status: string;
    startsOn: string;
    endsOn: string;
    startTime?: string | null;
    endTime?: string | null;
  }[];
}) {
  const { from, to } = leaveYear(input.today, input.startMonth);
  const dayHours = input.dayHours && input.dayHours > 0 ? input.dayHours : 8;
  const round = (n: number) => Math.round(n * 100) / 100;
  let booked = 0;
  let pending = 0;
  for (const r of input.requests) {
    if (r.kind !== "annual_leave") continue;
    let days = daysInside(r.startsOn, r.endsOn, from, to);
    if (r.startTime && r.endTime) {
      const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
      const hours = Math.max(0, mins(r.endTime) - mins(r.startTime)) / 60;
      days *= Math.min(1, hours / dayHours);
    }
    if (r.status === "approved") booked += days;
    else if (r.status === "pending" || r.status === "clarification_requested") pending += days;
  }
  return {
    from,
    to,
    entitlement: input.entitlement,
    booked: round(booked),
    pending: round(pending),
    left: round(input.entitlement - booked),
  };
}

/** Whether a date (YYYY-MM-DD) falls in an optional, inclusive date range. */
export function inRange(date: string, from?: string | null, to?: string | null): boolean {
  return (!from || from <= date) && (!to || date <= to);
}

export type HourStaffing = { hour: number; onDuty: number; needed: number };

/**
 * People on duty in each hour of one day (London time) against the staffing
 * levels set for that weekday. A shift counts in an hour if it overlaps it.
 */
export function hourlyStaffing(
  day: string,
  shifts: { startsAt: string; endsAt: string }[],
  requirements: { weekday: number; startTime: string; endTime: string; headcount: number }[],
): HourStaffing[] {
  const weekday = ((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
  const span = (iso: string) => {
    const p = londonParts(iso);
    return p.date === day ? p.minutes : p.date > day ? 24 * 60 : 0;
  };
  const todays = requirements.filter((r) => r.weekday === weekday);
  return Array.from({ length: 24 }, (_, hour) => {
    const from = hour * 60;
    const to = from + 60;
    const onDuty = shifts.filter((s) => span(s.startsAt) < to && span(s.endsAt) > from).length;
    const needed = todays
      .filter((r) => {
        const end = minutesOf(r.endTime) || 24 * 60;
        return minutesOf(r.startTime) < to && end > from;
      })
      .reduce((n, r) => n + r.headcount, 0);
    return { hour, onDuty, needed };
  });
}

export type RotaSort = "name" | "hours" | "start";

/** Orders people on the rota: by name, most hours first, or earliest first shift. */
export function sortPeople<P extends { membershipId: string; name: string }>(
  people: P[],
  sort: RotaSort,
  shifts: { membershipId: string | null; startsAt: string; hours: number }[],
): P[] {
  const hours = new Map<string, number>();
  const first = new Map<string, string>();
  for (const s of shifts) {
    if (!s.membershipId) continue;
    hours.set(s.membershipId, (hours.get(s.membershipId) ?? 0) + s.hours);
    const f = first.get(s.membershipId);
    if (!f || s.startsAt < f) first.set(s.membershipId, s.startsAt);
  }
  const byName = (a: P, b: P) => a.name.localeCompare(b.name, "en-GB");
  return [...people].sort((a, b) => {
    if (sort === "hours") {
      return (hours.get(b.membershipId) ?? 0) - (hours.get(a.membershipId) ?? 0) || byName(a, b);
    }
    if (sort === "start") {
      const x = first.get(a.membershipId);
      const y = first.get(b.membershipId);
      if (x && y && x !== y) return x < y ? -1 : 1;
      if (x && !y) return -1;
      if (!x && y) return 1;
    }
    return byName(a, b);
  });
}
