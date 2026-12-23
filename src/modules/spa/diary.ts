// Spa & Wellness: pure helpers for the diary board and the consultation panel.
import { addDays, isoToLondonLocal, londonLocalToIso } from "@/core/time";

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

/** `gone`: no longer used here. Shown only where a booking still names it, and takes no more. */
export type DiaryPerson = { id: string; name: string; gone?: boolean };
export type DiaryRoom = {
  id: string;
  name: string;
  kind: "treatment" | "nail_bar" | "thermal" | "other";
  /** Guests at one time. */
  capacity: number;
  /** Archived: as `DiaryPerson.gone`. */
  gone?: boolean;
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
  /** No longer used: it keeps the bookings it has and takes no more. */
  gone?: boolean;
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
    ...(x.gone ? { gone: true } : {}),
    appointments: inPlace.get(`${kind}:${x.id}`) ?? [],
  });
  const cols: DiaryColumn<A>[] = [];
  if (by === "therapist")
    for (const p of lists.therapists)
      if (!p.gone || inPlace.has(`therapist:${p.id}`)) cols.push(column("therapist", p));
  for (const r of lists.rooms)
    if ((!r.gone && (by === "room" || r.kind === "thermal")) || inPlace.has(`room:${r.id}`))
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

/**
 * Where a booking starts after a drag of `moved` minutes: its own start plus the movement in
 * quarter hours, inside the hours shown. No movement, no change, even off the quarter hour or
 * outside those hours; and it never ends up on the other side of where it was.
 */
export function movedStart(
  start: number,
  moved: number,
  length: number,
  from: number,
  to: number,
): number {
  const steps = Math.round(moved / STEP_MINUTES);
  if (!steps) return start;
  const up = Math.min(0, Math.ceil((from - start) / STEP_MINUTES));
  const down = Math.max(0, Math.floor((to - length - start) / STEP_MINUTES));
  return start + Math.max(up, Math.min(down, steps)) * STEP_MINUTES;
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
export type DropProblem = "needsTherapist" | "noTherapist" | "notAColumn" | "gone" | "noSuchTime";

/** Who and where a booking would be in after a drop on a column, or why it cannot go there. */
export function dropPlace(
  a: DiaryAppointment,
  column: Pick<DiaryColumn, "kind" | "id" | "gone">,
  by: "therapist" | "room",
  treatments: Pick<DiaryTreatment, "id" | "needsTherapist">[],
): Place | { problem: DropProblem } {
  const keep = { therapistId: a.therapist_id, roomId: a.room_id };
  const needs =
    treatments.find((t) => t.id === a.treatment_id)?.needsTherapist ?? a.therapist_id !== null;
  if (column.gone) return { problem: "gone" };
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

/** A saved move: the booking dragged, every guest who moved with it, and where they were put. */
export type SavedMove = { id: string; ids: string[]; put: DiaryMove };
export type UndoState = "ok" | "gone" | "movedOn" | "joined";

export const samePlace = (a: DiaryMove, b: DiaryMove) =>
  a.therapistId === b.therapistId &&
  a.roomId === b.roomId &&
  Date.parse(a.startsAt) === Date.parse(b.startsAt);

export const placeOf = (a: DiaryAppointment): DiaryMove => ({
  therapistId: a.therapist_id,
  roomId: a.room_id,
  startsAt: a.starts_at,
});

/**
 * Whether a move can still be undone. Not once somebody else has changed the booking, which would
 * overwrite their work, nor when it joined guests of the same booking who were already there: a
 * booking's guests move together, so they would be taken along to a time they never had.
 */
export function undoState(appointments: DiaryAppointment[], move: SavedMove): UndoState {
  const a = appointments.find((x) => x.id === move.id);
  if (!a || !canMove(a)) return "gone";
  if (!samePlace(placeOf(a), move.put)) return "movedOn";
  return moveGroup(appointments, a.id).every((x) => move.ids.includes(x.id)) ? "ok" : "joined";
}

/**
 * The messages to show after `next` (or once a new move starts): a refusal stays until it is
 * dismissed, and a success replaces the success before it.
 */
export function keepNotes<N extends { tone: "info" | "danger"; text: string }>(
  notes: N[],
  next?: N,
): N[] {
  const kept = notes.filter((n) => n.tone === "danger" && n.text !== next?.text);
  return next ? [...kept, next] : kept;
}

/**
 * Where this screen shows the guests who would move with a booking. The database refuses the move
 * if any of them, or who they are, has changed since. The booking itself is as it was picked up.
 */
export function seenGroup(appointments: DiaryAppointment[], a: DiaryAppointment) {
  const others = moveGroup(appointments, a.id).filter((x) => x.id !== a.id);
  return [a, ...others].map((x) => ({ id: x.id, ...placeOf(x) }));
}

/** The blocks that bookings are drawn over in their own column, where they cannot be reached. */
export function coveredBlocks(blocks: DiaryBlock[], columns: DiaryColumn[]): Set<string> {
  const under = (b: DiaryBlock) =>
    columns
      .filter((c) => c.id !== null && c.id === (b.room_id ?? b.therapist_id))
      .some((c) => c.appointments.some((a) => overlaps(b, { start: a.starts_at, end: a.ends_at })));
  return new Set(blocks.filter(under).map((b) => b.id));
}

/** Whether a block has a column of its own in this view: else it is said in words under the diary. */
export const hasColumn = (
  b: Pick<DiaryBlock, "room_id" | "therapist_id">,
  by: "therapist" | "room",
  rooms: Pick<DiaryRoom, "id" | "kind">[],
) =>
  by === "room"
    ? b.room_id !== null
    : b.therapist_id !== null || rooms.some((r) => r.id === b.room_id && r.kind === "thermal");

/**
 * Whether a block goes on past the start or the end of London day `day`. An end at midnight is the
 * end of its own day.
 */
export function blockEdges(b: Pick<DiaryBlock, "starts_at" | "ends_at">, day: string) {
  const end = isoToLondonLocal(b.ends_at);
  return {
    before: isoToLondonLocal(b.starts_at).slice(0, 10) < day,
    after: end.slice(0, 10) > day && end !== `${addDays(day, 1)}T00:00`,
  };
}

/**
 * A block's true start and end in words, on the board of London day `day`: "22:00" and "02:00 next
 * day", or "22:00 the day before" and "02:00". It is a day long at most, so it reaches no further.
 */
export function blockTimes(
  b: Pick<DiaryBlock, "starts_at" | "ends_at">,
  day: string,
  t: (key: "dayBefore" | "nextDay", values: { time: string }) => string,
): { from: string; to: string } {
  const { before, after } = blockEdges(b, day);
  const from = isoToLondonLocal(b.starts_at).slice(11);
  const to = isoToLondonLocal(b.ends_at).slice(11);
  return {
    from: before ? t("dayBefore", { time: from }) : from,
    // At the end of the day shown, midnight is 24:00.
    to: after ? t("nextDay", { time: to }) : dayMinutes(b.ends_at, day) === 1440 ? "24:00" : to,
  };
}

/** Whether a booking starts on London day `day`; one that began the evening before only ends on it. */
export const startsOn = (a: Pick<DiaryAppointment, "starts_at">, day: string) =>
  isoToLondonLocal(a.starts_at).slice(0, 10) === day;

type Window = { start: string; end: string };

/** Times are compared as instants: the database and `londonWindow` write them differently. */
export const startsWithin = (a: Pick<DiaryAppointment, "starts_at">, w: Window) =>
  Date.parse(a.starts_at) >= Date.parse(w.start) && Date.parse(a.starts_at) < Date.parse(w.end);

export const overlaps = (b: Pick<DiaryBlock, "starts_at" | "ends_at">, w: Window) =>
  Date.parse(b.starts_at) < Date.parse(w.end) && Date.parse(b.ends_at) > Date.parse(w.start);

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
