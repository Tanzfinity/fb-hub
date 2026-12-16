// Spa & Wellness: pure helpers for the diary and the consultation panel.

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
};

export type DiaryColumn = {
  id: string | null;
  name: string | null;
  appointments: DiaryAppointment[];
};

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

/**
 * True when a booking block is too short for time, guest and treatment on three lines
 * (2 px borders, 4 px padding, 15 px lines: 57 px), so time and guest share the first line.
 */
export function chipIsCompact(minutes: number, pxPerMinute: number): boolean {
  return minutes * pxPerMinute < 57;
}

/** True when a compact block has room for a second line (2 px borders, two 15 px lines: 34 px). */
export function chipShowsTreatment(minutes: number, pxPerMinute: number): boolean {
  return Math.max(28, minutes * pxPerMinute) >= 34;
}

/** Minutes between two instants. */
export function lengthMinutes(a: DiaryAppointment): number {
  return Math.round((Date.parse(a.ends_at) - Date.parse(a.starts_at)) / 60_000);
}

/**
 * One column per therapist or room, in the order given, each sorted by start; bookings with no
 * therapist or room (imports waiting for one) go in a last column with a null id, only when any.
 */
export function diaryColumns(
  appointments: DiaryAppointment[],
  by: "therapist" | "room",
  lists: { therapists: { id: string; name: string }[]; rooms: { id: string; name: string }[] },
): DiaryColumn[] {
  const key = (a: DiaryAppointment) => (by === "therapist" ? a.therapist_id : a.room_id);
  const sorted = [...appointments].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const known = by === "therapist" ? lists.therapists : lists.rooms;
  const ids = new Set(known.map((k) => k.id));
  const cols: DiaryColumn[] = known.map((k) => ({
    id: k.id,
    name: k.name,
    appointments: sorted.filter((a) => key(a) === k.id),
  }));
  const rest = sorted.filter((a) => {
    const k = key(a);
    return k === null || !ids.has(k);
  });
  if (rest.length > 0) cols.push({ id: null, name: null, appointments: rest });
  return cols;
}
