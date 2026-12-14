/**
 * Pure rules for holiday and unavailability requests (no I/O). The database is the
 * authority (public.request_leave, withdraw_request, …); these mirror its rules so pages
 * only offer what it will accept, and build the manager's cover and conflict view.
 */
import { addDays, isoToLondonLocal } from "@/core/time";

export type RequestKind = "leave" | "unavailability";
export type RequestStatus =
  "pending" | "approved" | "declined" | "cancelled" | "withdrawn" | "clarification_requested";

export const OPEN_STATUSES: readonly RequestStatus[] = ["pending", "clarification_requested"];

/** Badge tone per status (always shown with words). */
export const STATUS_TONE = {
  pending: "warning",
  clarification_requested: "info",
  approved: "success",
  declined: "danger",
  cancelled: "neutral",
  withdrawn: "neutral",
} as const satisfies Record<RequestStatus, string>;

export type MyRequest = {
  id: string;
  kind: RequestKind;
  status: RequestStatus;
  /** Null only for a weekly unavailability rule with no start date. */
  startsOn: string | null;
  endsOn: string | null;
  /** Unavailability: 1 = Monday for a weekly rule; null for specific dates. Leave: null. */
  weekday: number | null;
  startTime: string | null;
  endTime: string | null;
  /** Leave a manager recorded (the person cannot withdraw it). */
  recordedBy: string | null;
};

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
/** 1 = Monday … 7 = Sunday for a YYYY-MM-DD date. */
export const weekdayOf = (date: string) =>
  ((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;

type Span = { startsOn: string; endsOn: string; startTime: string | null; endTime: string | null };

/** Two leave spans overlap (the database rule in private.leave_overlaps). */
export function leaveOverlaps(a: Span, b: Span) {
  if (a.startsOn > b.endsOn || b.startsOn > a.endsOn) return false;
  if (!a.startTime || !a.endTime || !b.startTime || !b.endTime) return true;
  return minutes(a.startTime) < minutes(b.endTime) && minutes(b.startTime) < minutes(a.endTime);
}

/** Whether the person may withdraw (open) or cancel (approved) a request (as withdraw_request). */
export function canWithdraw(r: MyRequest, today: string) {
  if (r.recordedBy) return false;
  if (OPEN_STATUSES.includes(r.status)) return true;
  if (r.status !== "approved") return false;
  return r.kind === "unavailability" || (r.startsOn !== null && r.startsOn > today);
}

/** Over (ended before today) — only closed requests move to history. */
function isPast(r: MyRequest, today: string) {
  return !OPEN_STATUSES.includes(r.status) && r.endsOn !== null && r.endsOn < today;
}

/** The sections of the My requests page, keeping the order the requests came in. */
export function groupMyRequests<T extends MyRequest>(requests: T[], today: string) {
  const out = {
    answer: [] as T[],
    waiting: [] as T[],
    approved: [] as T[],
    declined: [] as T[],
    withdrawn: [] as T[],
    history: [] as T[],
  };
  for (const r of requests) {
    if (isPast(r, today)) out.history.push(r);
    else if (r.status === "clarification_requested") out.answer.push(r);
    else if (r.status === "pending") out.waiting.push(r);
    else if (r.status === "approved") out.approved.push(r);
    else if (r.status === "declined") out.declined.push(r);
    else out.withdrawn.push(r);
  }
  return out;
}

/**
 * The dates a request covers, for the cover view: its own dates, or for a weekly rule the
 * next four weeks (inside the rule's own dates).
 */
export function requestWindow(r: MyRequest, today: string): { from: string; to: string } {
  if (r.weekday === null && r.startsOn && r.endsOn) return { from: r.startsOn, to: r.endsOn };
  const from = r.startsOn && r.startsOn > today ? r.startsOn : today;
  const fourWeeks = addDays(from, 27);
  const to = r.endsOn && r.endsOn < fourWeeks ? r.endsOn : fourWeeks;
  return { from, to };
}

/** The person's open requests (needing their answer or waiting for a manager), oldest first. */
export function oldestOpen<T extends MyRequest & { createdAt: string }>(groups: {
  answer: T[];
  waiting: T[];
}): T[] {
  return [...groups.answer, ...groups.waiting].sort((a, b) =>
    a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0,
  );
}

export type ShiftLite = {
  id: string;
  membershipId: string | null;
  startsAt: string;
  endsAt: string;
};

/** The person's shifts the request would affect (dates, weekday of a weekly rule, part-day times). */
export function shiftsDuring<S extends ShiftLite>(
  shifts: S[],
  membershipId: string,
  r: MyRequest,
  today: string,
): S[] {
  const { from, to } = requestWindow(r, today);
  return shifts.filter((s) => {
    if (s.membershipId !== membershipId) return false;
    const start = isoToLondonLocal(s.startsAt);
    const day = start.slice(0, 10);
    if (day < from || day > to) return false;
    if (r.weekday !== null && weekdayOf(day) !== r.weekday) return false;
    if (!r.startTime || !r.endTime) return true;
    const end = isoToLondonLocal(s.endsAt);
    const startMin = minutes(start.slice(11, 16));
    const endMin = end.slice(0, 10) === day ? minutes(end.slice(11, 16)) : 24 * 60;
    return startMin < minutes(r.endTime) && endMin > minutes(r.startTime);
  });
}

export type OtherLeave = {
  id: string;
  membershipId: string;
  startsOn: string;
  endsOn: string;
  status: string;
};

/** Colleagues in the same departments with approved or open leave on overlapping dates. */
export function teamOverlap<L extends OtherLeave>(
  r: { id: string; membershipId: string; from: string; to: string },
  others: L[],
  sameDepartment: ReadonlySet<string>,
): L[] {
  return others.filter(
    (o) =>
      o.id !== r.id &&
      o.membershipId !== r.membershipId &&
      sameDepartment.has(o.membershipId) &&
      (o.status === "approved" || (OPEN_STATUSES as readonly string[]).includes(o.status)) &&
      o.startsOn <= r.to &&
      o.endsOn >= r.from,
  );
}

export type BusyDay = {
  name: string;
  kind: "event" | "blackout" | "bank_holiday";
  startsOn: string;
  endsOn: string;
};

/** Busy events and no-leave dates at the person's sites, and bank holidays, in the window. */
export function busyDays(
  window: { from: string; to: string },
  events: { name: string; kind: string; startsOn: string; endsOn: string; locationId: string }[],
  bankHolidays: { on: string; name: string }[],
  locationIds: readonly string[],
): BusyDay[] {
  const sites = new Set(locationIds);
  const out: BusyDay[] = events
    .filter(
      (e) =>
        sites.has(e.locationId) &&
        (e.kind === "event" || e.kind === "blackout") &&
        e.startsOn <= window.to &&
        e.endsOn >= window.from,
    )
    .map((e) => ({
      name: e.name,
      kind: e.kind as "event" | "blackout",
      startsOn: e.startsOn,
      endsOn: e.endsOn,
    }));
  for (const b of bankHolidays)
    if (b.on >= window.from && b.on <= window.to)
      out.push({ name: b.name, kind: "bank_holiday", startsOn: b.on, endsOn: b.on });
  return out;
}

/** Unavailability the person has given for the dates a manager is recording leave on. */
export type UnavailabilityWarning = {
  weekday: number | null;
  startsOn: string | null;
  endsOn: string | null;
  startTime: string | null;
  endTime: string | null;
  status: string;
  note: string | null;
};

/** What public.leave_record_warnings reports before a manager records leave. */
export type RecordWarnings = {
  /** The person already has open or approved leave there: the database refuses it. */
  leave: boolean;
  unavailability: UnavailabilityWarning[];
  /** Colleagues in the same department with open or approved leave on those dates. */
  teamOff: number;
};

const str = (v: unknown) => (typeof v === "string" ? v : null);

/** Reads the database's answer; anything malformed counts as no warning (the database still checks). */
export function parseRecordWarnings(raw: unknown): RecordWarnings {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const list = Array.isArray(o.unavailability) ? o.unavailability : [];
  return {
    leave: o.leave === true,
    teamOff: typeof o.team_off === "number" ? o.team_off : 0,
    unavailability: list
      .filter((u): u is Record<string, unknown> => !!u && typeof u === "object")
      .map((u) => ({
        weekday: typeof u.weekday === "number" ? u.weekday : null,
        startsOn: str(u.starts_on),
        endsOn: str(u.ends_on),
        startTime: str(u.start_time),
        endTime: str(u.end_time),
        status: str(u.status) ?? "approved",
        note: str(u.note),
      })),
  };
}

/** Warnings a manager must confirm before recording (they never block on their own). */
export function needsConfirm(w: RecordWarnings): boolean {
  return w.unavailability.length > 0 || w.teamOff > 0;
}
