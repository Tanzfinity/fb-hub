// Spa diary board: what the confirm, move, block and "several bookings" forms send. Pure (no
// "server-only"), shared by the server actions, the forms and their tests. The database functions
// check every rule again; this shapes the values and says plainly what is missing.
import { z } from "zod";
import { addDays, isoToLondonLocal, londonLocalToIso } from "@/core/time";
import { PAYMENTS } from "./booking";
import type { DiaryBlock } from "./diary";
import { dateSchema, timeSchema } from "./schemas";

export const MAX_BLOCK_TARGETS = 30;
export const MAX_BLOCK_REASON = 80;
export const MAX_MANY_BOOKINGS = 20;
export const MAX_MANY_GUESTS = 40;
export const MAX_GUESTS_EACH = 20;

export const confirmBookingSchema = z.object({
  bookingId: z.uuid(),
  confirmed: z.enum(["1", "0"]).transform((v) => v === "1"),
});

/** Where the person moving a booking saw one of its guests: the database refuses if it is elsewhere now. */
const seenSchema = z.object({
  id: z.uuid(),
  startsAt: z.iso.datetime({ offset: true }),
  therapistId: z.uuid().nullable(),
  roomId: z.uuid().nullable(),
});
/**
 * A drop on the diary. `startsAt` is an instant, not a wall-clock time, so the repeated hour when
 * the clocks go back is never ambiguous and Undo can send back the exact time it had.
 */
export const moveGroupSchema = z.object({
  appointmentId: z.uuid(),
  /** Null for a session that needs no therapist. */
  therapistId: z.uuid().nullable(),
  roomId: z.uuid(),
  startsAt: z.iso.datetime({ offset: true }),
  /** Every guest who moves, as the screen showed them. */
  seen: z.array(seenSchema).min(1).max(MAX_MANY_GUESTS),
});
export type MoveGroupInput = z.input<typeof moveGroupSchema>;

/** `p_seen` of the move functions. */
export const seenRows = (seen: MoveGroupInput["seen"]) =>
  seen.map((s) => ({
    id: s.id,
    starts_at: s.startsAt,
    therapist_id: s.therapistId,
    room_id: s.roomId,
  }));

/** A block as the person changing or removing it saw it: refused if it is different now. */
export const blockSeenSchema = z.object({
  startsAt: z.iso.datetime({ offset: true }),
  endsAt: z.iso.datetime({ offset: true }),
  roomId: z.uuid().nullable(),
  therapistId: z.uuid().nullable(),
  reason: z.string().nullable(),
});
export type BlockSeen = z.infer<typeof blockSeenSchema>;
export const blockSeen = (b: DiaryBlock): BlockSeen => ({
  startsAt: b.starts_at,
  endsAt: b.ends_at,
  roomId: b.room_id,
  therapistId: b.therapist_id,
  reason: b.reason,
});
/** `p_seen` of the block functions. */
export const blockSeenRow = (s: BlockSeen) => ({
  starts_at: s.startsAt,
  ends_at: s.endsAt,
  room_id: s.roomId,
  therapist_id: s.therapistId,
  reason: s.reason,
});
/** The `seen` field of the block forms, written by `JSON.stringify(blockSeen(block))`. */
const seenField = z
  .string()
  .transform((v, ctx) => {
    try {
      return JSON.parse(v) as unknown;
    } catch {
      ctx.addIssue({ code: "custom", message: "seen" });
      return z.NEVER;
    }
  })
  .pipe(blockSeenSchema);

/** `seen` may be missing: a page opened before this was added does not send it. */
export const unblockSchema = z.object({ blockId: z.uuid(), seen: seenField.nullable() });

/** What is wrong with a form: `key` names a message under spa.diaryForms.errors. */
export type DiaryFormProblem = {
  key:
    | "targets"
    | "target"
    | "tooManyTargets"
    | "when"
    | "endBeforeStart"
    | "tooLong"
    | "noSuchTime"
    | "reason"
    | "treatment"
    | "room"
    | "rows"
    | "guestName"
    | "guests"
    | "stayRef"
    | "payment"
    | "stayNeeded"
    | "tooManyGuests";
  /** 1-based row, for a problem with one booking. */
  row?: number;
};
export type Parsed<T> =
  { ok: true; value: T } | { ok: false; problem: DiaryFormProblem | "invalid" };

const no = (key: DiaryFormProblem["key"], row?: number) =>
  ({ ok: false, problem: { key, ...(row ? { row } : {}) } }) as const;
const invalid = { ok: false, problem: "invalid" } as const;
const text = (fd: FormData, name: string) => {
  const v = fd.get(name);
  return typeof v === "string" ? v.trim() : "";
};
const texts = (fd: FormData, name: string) =>
  fd.getAll(name).map((v) => (typeof v === "string" ? v.trim() : ""));
const isUuid = (v: string) => z.uuid().safeParse(v).success;

/** A London date and time as an instant; null for a time the clocks skip in spring. */
export function londonInstant(date: string, time: string): string | null {
  const local = `${date}T${time}`;
  const iso = londonLocalToIso(local);
  return iso && isoToLondonLocal(iso) === local ? iso : null;
}

export type BlockInput = {
  locationId: string;
  rooms: string[];
  therapists: string[];
  startsAt: string;
  endsAt: string;
  reason: string | null;
  force: boolean;
};

/** The day a block ends on: the next one when that is ticked, or when it ends at midnight. */
export const blockEndDate = (date: string, to: string, nextDay: boolean) =>
  nextDay || to === "00:00" ? addDays(date, 1) : date;

/**
 * The start and end of a block form. A time left as it was (`seen`) keeps its exact instant, which
 * matters in the hour that comes twice in October.
 */
function readBlockTimes(
  fd: FormData,
  seen?: BlockSeen,
): Parsed<{ startsAt: string; endsAt: string }> {
  const [date, from, to] = [text(fd, "date"), text(fd, "from"), text(fd, "to")];
  if (
    !dateSchema.safeParse(date).success ||
    !timeSchema.safeParse(from).success ||
    !timeSchema.safeParse(to).success
  )
    return no("when");
  const endDate = blockEndDate(date, to, text(fd, "nextDay") === "1");
  if (endDate === date && to <= from) return no("endBeforeStart");
  if (endDate !== date && to > from) return no("tooLong");
  const instant = (day: string, time: string, was?: string) =>
    was && isoToLondonLocal(was) === `${day}T${time}` ? was : londonInstant(day, time);
  const startsAt = instant(date, from, seen?.startsAt);
  const endsAt = instant(endDate, to, seen?.endsAt);
  if (!startsAt || !endsAt) return no("noSuchTime");
  return { ok: true, value: { startsAt, endsAt } };
}

/** Reads the block form. An end of 00:00 is midnight at the end of the day. */
export function parseBlockForm(fd: FormData): Parsed<BlockInput> {
  const locationId = text(fd, "locationId");
  const rooms = [...new Set(texts(fd, "rooms"))];
  const therapists = [...new Set(texts(fd, "therapists"))];
  if (![locationId, ...rooms, ...therapists].every(isUuid)) return invalid;
  const targets = rooms.length + therapists.length;
  if (targets < 1) return no("targets");
  if (targets > MAX_BLOCK_TARGETS) return no("tooManyTargets");
  const times = readBlockTimes(fd);
  if (!times.ok) return times;
  const reason = text(fd, "reason");
  if (reason.length > MAX_BLOCK_REASON) return no("reason");
  return {
    ok: true,
    value: {
      locationId,
      rooms,
      therapists,
      ...times.value,
      reason: reason || null,
      force: text(fd, "force") === "1",
    },
  };
}

export type EditBlockInput = Pick<BlockInput, "startsAt" | "endsAt" | "reason" | "force"> & {
  blockId: string;
  roomId: string | null;
  therapistId: string | null;
  seen: BlockSeen;
};

/** Reads the form that changes one block: `target` is one "room:<id>" or "therapist:<id>". */
export function parseEditBlockForm(fd: FormData): Parsed<EditBlockInput> {
  const blockId = text(fd, "blockId");
  const seen = seenField.safeParse(fd.get("seen"));
  if (!isUuid(blockId) || !seen.success) return invalid;
  const target = text(fd, "target");
  if (!target) return no("target");
  const [kind, id] = target.split(":");
  if ((kind !== "room" && kind !== "therapist") || !isUuid(id ?? "")) return invalid;
  const times = readBlockTimes(fd, seen.data);
  if (!times.ok) return times;
  const reason = text(fd, "reason");
  if (reason.length > MAX_BLOCK_REASON) return no("reason");
  return {
    ok: true,
    value: {
      blockId,
      roomId: kind === "room" ? id : null,
      therapistId: kind === "therapist" ? id : null,
      ...times.value,
      reason: reason || null,
      force: text(fd, "force") === "1",
      seen: seen.data,
    },
  };
}

export type Payment = (typeof PAYMENTS)[number];
export const isPayment = (v: string | undefined): v is Payment =>
  (PAYMENTS as readonly (string | undefined)[]).includes(v);

export type ManyBooking = {
  guest_name: string;
  guests: number;
  guest_stay_ref: string | null;
  payment: Payment;
};
export type BookManyInput = {
  locationId: string;
  treatmentId: string;
  roomId: string;
  startsAt: string;
  bookings: ManyBooking[];
};

/**
 * Reads the "several bookings" form: one `guestName`, `guests`, `payment` and `stayRef` per row. Nothing is
 * dropped quietly: a row left empty is a problem to fix or remove, never a guest not booked.
 */
export function parseBookManyForm(fd: FormData): Parsed<BookManyInput> {
  const locationId = text(fd, "locationId");
  if (!isUuid(locationId)) return invalid;
  const treatmentId = text(fd, "treatmentId");
  if (!isUuid(treatmentId)) return no("treatment");
  const roomId = text(fd, "roomId");
  if (!isUuid(roomId)) return no("room");
  const [date, start] = [text(fd, "date"), text(fd, "start")];
  if (!dateSchema.safeParse(date).success || !timeSchema.safeParse(start).success)
    return no("when");
  const startsAt = londonInstant(date, start);
  if (!startsAt) return no("noSuchTime");
  const names = texts(fd, "guestName");
  const guests = texts(fd, "guests");
  const payments = texts(fd, "payment");
  const stays = texts(fd, "stayRef");
  if (names.length < 1 || names.length > MAX_MANY_BOOKINGS) return no("rows");
  const bookings: ManyBooking[] = [];
  for (const [i, name] of names.entries()) {
    if (name.length < 1 || name.length > 80) return no("guestName", i + 1);
    const n = Number(guests[i]);
    if (!/^\d{1,2}$/.test(guests[i] ?? "") || n < 1 || n > MAX_GUESTS_EACH)
      return no("guests", i + 1);
    const payment = payments[i];
    if (!isPayment(payment)) return no("payment", i + 1);
    const stay = stays[i] ?? "";
    if (stay.length > 20) return no("stayRef", i + 1);
    if (payment === "room_charge" && !stay) return no("stayNeeded", i + 1);
    bookings.push({ guest_name: name, guests: n, guest_stay_ref: stay || null, payment });
  }
  if (bookings.reduce((sum, b) => sum + b.guests, 0) > MAX_MANY_GUESTS) return no("tooManyGuests");
  return { ok: true, value: { locationId, treatmentId, roomId, startsAt, bookings } };
}

/** Guests typed so far, counting only rows with a usable number. */
export function guestTotal(rows: readonly { guests: string }[]): number {
  return rows.reduce((sum, r) => {
    const n = Number(r.guests);
    return sum + (Number.isInteger(n) && n > 0 ? n : 0);
  }, 0);
}

export type FormRoom = {
  id: string;
  name: string;
  kind: "treatment" | "nail_bar" | "thermal" | "other";
};
export type ThermalTreatment = {
  id: string;
  name: string;
  minutes: number;
  needsTherapist: boolean;
  /** Kinds of room it may go in; empty means any (`spa_treatments.room_kinds`). */
  roomKinds: string[];
};

/** The rooms a treatment may go in, thermal rooms first. */
export function roomsFor<R extends FormRoom>(
  treatment: ThermalTreatment | undefined,
  rooms: readonly R[],
): R[] {
  const kinds = treatment?.roomKinds ?? [];
  const fit = rooms.filter((r) => kinds.length === 0 || kinds.includes(r.kind));
  return [...fit.filter((r) => r.kind === "thermal"), ...fit.filter((r) => r.kind !== "thermal")];
}

/** Turns a quick choice on (adds what is missing) or, when all of it is chosen, off. */
export function toggleAll(chosen: readonly string[], group: readonly string[]): string[] {
  return group.every((id) => chosen.includes(id))
    ? chosen.filter((id) => !group.includes(id))
    : [...new Set([...chosen, ...group])];
}
