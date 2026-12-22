// Spa & Wellness: pure helpers for the diary board and the consultation panel.
import { isoToLondonLocal, londonLocalToIso } from "@/core/time";

export type DiaryAppointment = {
  id: string;
  starts_at: string;
  ends_at: string;
  status: "booked" | "checked_in" | "completed" | "cancelled" | "no_show";
  source: "manual" | "integration";
  clash: boolean;
  therapist_id: string | null;
  room_id: string | null;
  treatment_id: string | null;
  unmapped_code: string | null;
  guest_name: string | null;
  booking_id: string;
  /** Minutes to get the room ready afterwards, as stored when it was booked. */
  turnover_minutes: number;
  /** The guest has confirmed (`spa_bookings.confirmed_at`), for the whole booking. */
  confirmed: boolean;
};

/** Time taken out of the diary for one room or one therapist. */
export type DiaryBlock = {
  id: string;
  room_id: string | null;
  therapist_id: string | null;
  starts_at: string;
  ends_at: string;
  reason: string | null;
};

export type DiaryPerson = { id: string; name: string };
export type DiaryRoom = {
  id: string;
  name: string;
  kind: "treatment" | "nail_bar" | "thermal" | "other";
  /** Guests at one time. */
  capacity: number;
};
export type DiaryTreatment = {
  id: string;
  name: string;
  minutes: number;
  needsTherapist: boolean;
  /** Kinds of room it may go in; empty means any. */
  roomKinds: string[];
  /** Kept for the names of older bookings; not offered for new ones. */
  archived: boolean;
};

export type DiaryColumn<A extends DiaryAppointment = DiaryAppointment> = {
  /** `none` holds bookings still waiting for a therapist or a room. */
  kind: "therapist" | "room" | "none";
  id: string | null;
  name: string | null;
  appointments: A[];
};

/** What a booking looks like. Each tone is also the key of its word in `spa.board.tone`. */
export type BookingTone =
  "booked" | "confirmed" | "checked_in" | "completed" | "cancelled" | "no_show";

/** Grey, light blue, green and so on: one rule for every place a spa booking is shown. */
export function bookingTone(a: Pick<DiaryAppointment, "status" | "confirmed">): BookingTone {
  return a.status === "booked" && a.confirmed ? "confirmed" : a.status;
}

const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/** Pixels from the top of the day for a London time "HH:MM" (never above the day's start). */
export function slotTop(startsAt: string, dayStart: string, pxPerMinute: number): number {
  return Math.max(0, minutesOf(startsAt) - minutesOf(dayStart)) * pxPerMinute;
}

/** True once nothing has been typed or clicked for the idle minutes (the consultation closes). */
export function isIdle(lastInputAt: number, now: number, idleMinutes: number): boolean {
  return now - lastInputAt >= idleMinutes * 60_000;
}

const LONDON = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** "HH:MM" in London time. */
export function londonTime(iso: string): string {
  return LONDON.format(new Date(iso));
}

/** Minutes between two instants. */
export function lengthMinutes(a: DiaryAppointment): number {
  return Math.round((Date.parse(a.ends_at) - Date.parse(a.starts_at)) / 60_000);
}

/** Booked or checked in: it holds its place in the diary. */
const holdsPlace = (a: Pick<DiaryAppointment, "status">) =>
  a.status === "booked" || a.status === "checked_in";

/**
 * One column per therapist or room, in the order given, each sorted by start. By therapist, a
 * booking that needs no therapist goes in a column named after its room, and every thermal room
 * has one even when it is empty. Bookings still waiting for a therapist or room (imports) go in a
 * last column with a null id, only when there are any.
 */
export function diaryColumns<A extends DiaryAppointment>(
  appointments: A[],
  by: "therapist" | "room",
  lists: {
    therapists: DiaryPerson[];
    rooms: (DiaryPerson & { kind?: DiaryRoom["kind"] })[];
    treatments?: Pick<DiaryTreatment, "id" | "needsTherapist">[];
  },
): DiaryColumn<A>[] {
  const sorted = [...appointments].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const alone = new Set((lists.treatments ?? []).filter((t) => !t.needsTherapist).map((t) => t.id));
  const people = new Set(lists.therapists.map((p) => p.id));
  const rooms = new Set(lists.rooms.map((r) => r.id));
  const place = (a: A): string | null => {
    if (by === "room") return a.room_id && rooms.has(a.room_id) ? `room:${a.room_id}` : null;
    if (a.therapist_id) return people.has(a.therapist_id) ? `therapist:${a.therapist_id}` : null;
    const roomOnly = a.treatment_id && alone.has(a.treatment_id);
    return roomOnly && a.room_id && rooms.has(a.room_id) ? `room:${a.room_id}` : null;
  };
  const inPlace = new Map<string | null, A[]>();
  for (const a of sorted) inPlace.set(place(a), [...(inPlace.get(place(a)) ?? []), a]);
  const column = (kind: "therapist" | "room", x: DiaryPerson): DiaryColumn<A> => ({
    kind,
    id: x.id,
    name: x.name,
    appointments: inPlace.get(`${kind}:${x.id}`) ?? [],
  });
  const cols = by === "therapist" ? lists.therapists.map((p) => column("therapist", p)) : [];
  for (const r of lists.rooms)
    if (by === "room" || r.kind === "thermal" || inPlace.has(`room:${r.id}`))
      cols.push(column("room", r));
  const rest = inPlace.get(null);
  if (rest) cols.push({ kind: "none", id: null, name: null, appointments: rest });
  return cols;
}

/** Guests of one booking shown as one card: same treatment, room, time and status. */
export type DiaryCard<A extends DiaryAppointment = DiaryAppointment> = {
  /** The first guest's appointment: the one the card opens and moves. */
  lead: A;
  guests: number;
  clash: boolean;
};

export function diaryCards<A extends DiaryAppointment>(appointments: A[]): DiaryCard<A>[] {
  const cards = new Map<string, DiaryCard<A>>();
  for (const a of appointments) {
    const key = JSON.stringify([
      a.booking_id,
      a.treatment_id,
      a.unmapped_code,
      a.room_id,
      a.therapist_id,
      Date.parse(a.starts_at),
      Date.parse(a.ends_at),
      bookingTone(a),
    ]);
    const card = cards.get(key);
    if (card) {
      card.guests += 1;
      card.clash ||= a.clash;
    } else cards.set(key, { lead: a, guests: 1, clash: a.clash });
  }
  return [...cards.values()];
}

/** Minutes since midnight on London day `day`; 0 before that day and 1,440 after it. */
export function dayMinutes(iso: string, day: string): number {
  const local = isoToLondonLocal(iso);
  const date = local.slice(0, 10);
  if (date !== day) return date < day ? 0 : 1440;
  return minutesOf(local.slice(11));
}

export const hhmm = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** A shared room's column shows places used: a thermal suite, or any room for more than a couple. */
export const isSharedRoom = (r: DiaryRoom) => r.kind === "thermal" || r.capacity > 2;

/**
 * How many places of a room are taken through the day, counted as the booking rule counts them:
 * one per guest booked or checked in, until the room has been made ready again. Empty periods
 * are left out.
 */
export function placesUsed(
  appointments: DiaryAppointment[],
  roomId: string,
  day: string,
): { from: number; to: number; used: number }[] {
  const spans = appointments
    .filter((a) => a.room_id === roomId && holdsPlace(a))
    .map((a) => ({
      from: dayMinutes(a.starts_at, day),
      to: Math.min(1440, dayMinutes(a.ends_at, day) + a.turnover_minutes),
    }));
  const edges = [...new Set(spans.flatMap((s) => [s.from, s.to]))].sort((a, b) => a - b);
  const periods: { from: number; to: number; used: number }[] = [];
  edges.slice(1).forEach((to, i) => {
    const from = edges[i];
    const used = spans.filter((s) => s.from <= from && s.to >= to).length;
    const last = periods.at(-1);
    if (last && last.to === from && last.used === used) last.to = to;
    else if (used) periods.push({ from, to, used });
  });
  return periods;
}

/** The diary's scale: 96 px an hour, so half an hour is 48 px and a quarter is 24 px. */
export const PX_PER_MINUTE = 1.6;
/** The height a short booking grows to when there is room under it: a full touch target. */
export const CARD_TARGET = 44;
/** No booking is ever shorter than this (WCAG 2.2, 2.5.8). */
export const CARD_MIN = 24;

/**
 * How tall each booking in one column is: its true length, but a short one grows to 44 px or to
 * the next booking, whichever comes first, and never below 24 px. Bookings that overlap in time
 * are drawn side by side, so they do not limit each other.
 */
export function compactHeights(
  boxes: { id: string; top: number; height: number }[],
  limit: number,
): Map<string, number> {
  return new Map(
    boxes.map((b) => {
      const after = boxes.filter((o) => o.id !== b.id && o.top >= b.top + b.height - 0.5);
      const room = Math.min(limit, ...after.map((o) => o.top)) - b.top;
      const grown = Math.max(b.height, Math.min(CARD_TARGET, room), CARD_MIN);
      return [b.id, Math.min(grown, Math.max(CARD_MIN, limit - b.top))];
    }),
  );
}

/**
 * Side-by-side places for boxes that overlap on screen, so none hides under another: each box's
 * lane, how many lanes its own overlapping run has, and the most lanes the column needs.
 */
export function assignLanes(boxes: { id: string; top: number; height: number }[]) {
  const lane = new Map<string, number>();
  const lanes = new Map<string, number>();
  let run: string[] = [];
  let ends: number[] = [];
  let count = 1;
  const close = () => {
    for (const id of run) lanes.set(id, ends.length);
    count = Math.max(count, ends.length);
    run = [];
    ends = [];
  };
  for (const b of [...boxes].sort((x, y) => x.top - y.top)) {
    if (ends.every((end) => end <= b.top + 0.5)) close();
    const free = ends.findIndex((end) => end <= b.top + 0.5);
    const i = free === -1 ? ends.length : free;
    ends[i] = b.top + b.height;
    lane.set(b.id, i);
    run.push(b.id);
  }
  close();
  return { lane, lanes, count };
}

// Moving a booking ------------------------------------------------------------------------------

/** Bookings move in quarter-hour steps. */
export const STEP_MINUTES = 15;

/** Only a live booking made here moves: imports change in the booking system. */
export function canMove(a: Pick<DiaryAppointment, "status" | "source">): boolean {
  return a.source === "manual" && holdsPlace(a);
}

/** The nearest quarter hour that keeps the whole booking inside the hours shown. */
export function snapStart(minutes: number, length: number, from: number, to: number): number {
  const last = Math.floor((to - length) / STEP_MINUTES) * STEP_MINUTES;
  const first = Math.ceil(from / STEP_MINUTES) * STEP_MINUTES;
  const snapped = Math.round(minutes / STEP_MINUTES) * STEP_MINUTES;
  return Math.max(first, Math.min(last, snapped));
}

/**
 * The instant of a London wall-clock time on `day`, or null when there is no such time: the hour
 * the clocks skip in March. In October the repeated hour means its first or second pass as
 * `londonLocalToIso` decides.
 */
export function londonSlotIso(day: string, minutes: number): string | null {
  if (minutes < 0 || minutes >= 1440) return null;
  const local = `${day}T${hhmm(minutes)}`;
  const iso = londonLocalToIso(local);
  return iso && isoToLondonLocal(iso) === local ? iso : null;
}

export type Place = { therapistId: string | null; roomId: string | null };
export type DropProblem = "needsTherapist" | "noTherapist" | "notAColumn" | "noSuchTime";

/** Who and where a booking would be in after a drop on a column, or why it cannot go there. */
export function dropPlace(
  a: DiaryAppointment,
  column: Pick<DiaryColumn, "kind" | "id">,
  by: "therapist" | "room",
  treatments: Pick<DiaryTreatment, "id" | "needsTherapist">[],
): Place | { problem: DropProblem } {
  const keep = { therapistId: a.therapist_id, roomId: a.room_id };
  const needs =
    treatments.find((t) => t.id === a.treatment_id)?.needsTherapist ?? a.therapist_id !== null;
  if (column.kind === "none")
    return (by === "room" ? a.room_id : a.therapist_id) ? { problem: "notAColumn" } : keep;
  if (column.kind === "therapist")
    return needs ? { ...keep, therapistId: column.id } : { problem: "noTherapist" };
  if (by === "therapist" && needs) return { problem: "needsTherapist" };
  return { ...keep, roomId: column.id };
}

/** Closed time between `from` and `to`, in minutes. No opening hours set means always open. */
export function closedBands(
  open: { opens: string; closes: string }[] | null,
  closed: boolean,
  from: number,
  to: number,
): [number, number][] {
  if (closed) return [[from, to]];
  if (!open) return [];
  const bands: [number, number][] = [];
  let at = from;
  for (const h of [...open].sort((a, b) => a.opens.localeCompare(b.opens))) {
    const opens = Math.min(to, minutesOf(h.opens));
    if (opens > at) bands.push([at, opens]);
    at = Math.max(at, minutesOf(h.closes));
  }
  if (at < to) bands.push([at, to]);
  return bands;
}

/** A shown block or closed time that a booking would run into. The database checks again. */
export function areaProblem(
  place: Place,
  start: number,
  length: number,
  day: string,
  blocks: DiaryBlock[],
  bands: [number, number][],
): "blocked" | "closed" | null {
  const hits = (from: number, to: number) => from < start + length && to > start;
  if (bands.some(([from, to]) => hits(from, to))) return "closed";
  const mine = blocks.filter(
    (b) =>
      (b.room_id !== null && b.room_id === place.roomId) ||
      (b.therapist_id !== null && b.therapist_id === place.therapistId),
  );
  return mine.some((b) => hits(dayMinutes(b.starts_at, day), dayMinutes(b.ends_at, day)))
    ? "blocked"
    : null;
}

export type DiaryMove = Place & { startsAt: string };

/** The guests who move together: one booking's same treatment, room and start (as the database). */
export function moveGroup<A extends DiaryAppointment>(appointments: A[], id: string): A[] {
  const a = appointments.find((x) => x.id === id);
  if (!a) return [];
  return appointments.filter(
    (x) =>
      x.id === id ||
      (canMove(x) &&
        x.booking_id === a.booking_id &&
        x.treatment_id === a.treatment_id &&
        x.room_id === a.room_id &&
        Date.parse(x.starts_at) === Date.parse(a.starts_at)),
  );
}

/** The diary as it will be once a move is saved: the therapist changes for the moved guest only. */
export function applyMove<A extends DiaryAppointment>(
  appointments: A[],
  id: string,
  move: DiaryMove,
): A[] {
  const group = new Set(moveGroup(appointments, id).map((a) => a.id));
  const start = Date.parse(move.startsAt);
  return appointments.map((a) =>
    group.has(a.id)
      ? {
          ...a,
          starts_at: move.startsAt,
          ends_at: new Date(start + Date.parse(a.ends_at) - Date.parse(a.starts_at)).toISOString(),
          room_id: move.roomId,
          therapist_id: a.id === id ? move.therapistId : a.therapist_id,
        }
      : a,
  );
}

export const isLive = (a: Pick<DiaryAppointment, "status">) =>
  a.status !== "cancelled" && a.status !== "no_show";

export type AppointmentProblem = "clash" | "unmapped" | "noTherapist" | "noRoom";

/** No therapist yet, for a treatment that needs one (a thermal session does not). */
export const missesTherapist = (a: { therapist_id: string | null; needsTherapist?: boolean }) =>
  !a.therapist_id && a.needsTherapist !== false;

/** The same bookings, each saying whether its treatment is given by a therapist. */
export const withNeeds = <T extends DiaryAppointment>(
  list: T[],
  treatments: Pick<DiaryTreatment, "id" | "needsTherapist">[],
) => {
  const alone = new Set(treatments.filter((t) => !t.needsTherapist).map((t) => t.id));
  return list.map((a) => ({ ...a, needsTherapist: !alone.has(a.treatment_id ?? "") }));
};

/** Live bookings that need someone, and why: the diary, the spa page and the dashboard agree. */
export function clashes<T extends DiaryAppointment & { needsTherapist?: boolean }>(
  list: T[],
): { appointment: T; problems: AppointmentProblem[] }[] {
  return list.filter(isLive).flatMap((a) => {
    const problems: AppointmentProblem[] = [];
    if (a.clash) problems.push("clash");
    if (a.unmapped_code) problems.push("unmapped");
    if (missesTherapist(a)) problems.push("noTherapist");
    if (!a.room_id) problems.push("noRoom");
    return problems.length ? [{ appointment: a, problems }] : [];
  });
}
