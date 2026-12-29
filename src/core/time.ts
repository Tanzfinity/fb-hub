/**
 * Time helpers. Everything is stored in UTC and shown in Europe/London.
 * Pure functions (no "server-only") so they can be unit-tested and used anywhere.
 */
export const LONDON = "Europe/London";

/** Offset in minutes of a time zone from UTC at a given instant (e.g. +60 in BST). */
export function zoneOffsetMinutes(at: Date, timeZone = LONDON): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    timeZoneName: "shortOffset",
  }).formatToParts(at);
  const name = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const match = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(name);
  if (!match) return 0;
  const sign = match[1] === "-" ? -1 : 1;
  return sign * (Number(match[2]) * 60 + Number(match[3] ?? 0));
}

/**
 * Converts a wall-clock value from a datetime-local input ("2026-12-01T09:30")
 * interpreted in London time into a UTC ISO string. Returns null if invalid.
 */
export function londonLocalToIso(value: string | null | undefined): string | null {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  const asUtc = Date.UTC(y, mo - 1, d, h, mi);
  // Use the offset at the target instant (correct across BST changes).
  const firstGuess = asUtc - zoneOffsetMinutes(new Date(asUtc)) * 60_000;
  const offset = zoneOffsetMinutes(new Date(firstGuess));
  const result = new Date(asUtc - offset * 60_000);
  return Number.isNaN(result.getTime()) ? null : result.toISOString();
}

/**
 * londonLocalToIso() for a form that was filled from `current`: a value that was not changed gives
 * `current` back. A form has no seconds, and in the hour that happens twice when the clocks go back
 * it cannot say which one was meant, so reading it again would move the time.
 */
export function londonLocalToIsoKeeping(
  value: string | null | undefined,
  current: string | null | undefined,
): string | null {
  if (value && current && isoToLondonLocal(current) === value) return current;
  return londonLocalToIso(value);
}

/** ISO → value for a datetime-local input in London time. */
export function isoToLondonLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: LONDON,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/** Today's date in London as YYYY-MM-DD. */
export function londonToday(now = new Date()): string {
  return isoToLondonLocal(now.toISOString()).slice(0, 10);
}

/** DD/MM/YYYY, HH:mm in London time. */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: LONDON,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}

/** DD/MM/YYYY in London time. Accepts an ISO timestamp or a YYYY-MM-DD date. */
export function formatDate(value: string | null | undefined): string {
  if (!value) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-");
    return `${d}/${m}/${y}`;
  }
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: LONDON,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(value));
}

/**
 * Contract grants store an exclusive end (00:00 London on the day after the last included day).
 * Shows the last included day as DD/MM/YYYY; empty for an open-ended grant.
 */
export function contractEndDate(validTo: string | null | undefined): string {
  return formatDate(contractEndInput(validTo));
}

/** The last included day of a contract grant as YYYY-MM-DD (for date inputs); empty if open-ended. */
export function contractEndInput(validTo: string | null | undefined): string {
  if (!validTo) return "";
  return londonToday(new Date(new Date(validTo).getTime() - 1));
}

/** HH:mm in London from a timestamp ("2026-12-04T17:30:00Z" → "17:30"). */
export function formatClock(iso: string | null | undefined): string {
  return isoToLondonLocal(iso).slice(11, 16);
}

/** A time-of-day column ("17:30:00") as HH:MM. For timestamps use formatClock. */
export function formatTime(value: string | null | undefined): string {
  return value ? value.slice(0, 5) : "";
}

/** Current time in milliseconds. Server components call this once per request. */
export function nowMs(): number {
  return Date.now();
}

/** The London calendar date (YYYY-MM-DD) `days` days ago. */
export function isoDateDaysAgo(days: number): string {
  return addDays(londonToday(), -days);
}

/** Adds whole days to a YYYY-MM-DD date (calendar arithmetic, no time zones). */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "Monday 7 December": today's date in words, in London, for the desktop context row. */
export function formatLongDate(at: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: LONDON,
    weekday: "long",
    day: "numeric",
    month: "long",
  })
    .format(at)
    .replace(",", "");
}
