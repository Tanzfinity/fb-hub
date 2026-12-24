// Spa booking: turns the booking panel's form into the payload `spa_book_booking` takes.
// Pure (no "server-only") so it can be unit-tested. The database function checks every rule
// again (slots, capacity, packages, vouchers); this only shapes and pre-checks the values.
import { z } from "zod";
import { londonLocalToIso } from "@/core/time";

export const PAYMENTS = ["unpaid", "desk", "room_charge"] as const;
export const SOURCES = ["desk", "phone"] as const;
export const BOOKING_STATUSES = [
  "requested",
  "confirmed",
  "checked_in",
  "completed",
  "cancelled",
  "no_show",
] as const;
/**
 * What staff read for a booking. The header's own status `confirmed` only means "live": the app
 * says "Booked" until someone records that the guest confirmed (`confirmed_at`).
 */
export const BOOKING_WORDS = [
  "requested",
  "booked",
  "confirmed",
  "checked_in",
  "completed",
  "cancelled",
  "no_show",
] as const;
export type BookingWord = (typeof BOOKING_WORDS)[number];
export const MAX_LINES = 20;

export function bookingWord(b: {
  status: (typeof BOOKING_STATUSES)[number];
  confirmed_at: string | null;
}): BookingWord {
  return b.status === "confirmed" && !b.confirmed_at ? "booked" : b.status;
}

/** The word for one appointment of a booking confirmed at `confirmedAt` (null: not confirmed). */
export function appointmentWord(
  status: Exclude<BookingWord, "requested" | "confirmed">,
  confirmedAt: string | null | undefined,
): BookingWord {
  return status === "booked" && confirmedAt ? "confirmed" : status;
}

/** Badge tones for the words, close to the diary's: confirmed plum, checked in green. */
export const WORD_TONE = {
  requested: "warning",
  booked: "neutral",
  confirmed: "info",
  checked_in: "success",
  completed: "accent",
  cancelled: "neutral",
  no_show: "neutral",
} as const satisfies Record<BookingWord, string>;

/** The stored status and confirmation that a word chosen in the bookings filter stands for. */
export function wordFilter(word: BookingWord): {
  status: (typeof BOOKING_STATUSES)[number];
  confirmed?: boolean;
} {
  if (word === "booked") return { status: "confirmed", confirmed: false };
  if (word === "confirmed") return { status: "confirmed", confirmed: true };
  return { status: word };
}

/**
 * The free times to offer: the first in each quarter of an hour. `spa_availability` returns one
 * every 5 minutes, which is too many to show; cutting the list short hid the evening instead.
 */
export function quarterHourSlots<T extends { starts_at: string }>(slots: readonly T[]): T[] {
  const seen = new Set<number>();
  return slots.filter((s) => {
    const quarter = Math.floor(Date.parse(s.starts_at) / 900_000);
    if (seen.has(quarter)) return false;
    seen.add(quarter);
    return true;
  });
}

/** True when a booking's guest details were erased or purged: both blank the name to "—". */
export function isErasedGuest(name: string | null): boolean {
  return name === null || name === "—";
}

/** A room charge: the whole booking, or the balance of a booking part-paid by voucher. */
export function isRoomCharge(b: { payment: string; balance_method: string | null }): boolean {
  return b.payment === "room_charge" || b.balance_method === "room_charge";
}

export type BookingLineForm = {
  guestLabel?: string;
  treatmentId: string;
  /** London wall-clock "HH:MM" on the booking's date. */
  start: string;
  therapistId?: string;
  /** The second therapist of a couples treatment (guests = 2). */
  therapist2Id?: string;
  roomId: string;
  guests: 1 | 2;
};

export type BookingForm = {
  date: string;
  guestName: string;
  guestEmail?: string;
  guestPhone?: string;
  stayRef?: string;
  notes?: string;
  payment: (typeof PAYMENTS)[number];
  source: (typeof SOURCES)[number];
  packageId?: string;
  voucherCode?: string;
  voucherOverride?: boolean;
  lines: BookingLineForm[];
};

export type BookingPayloadLine = {
  guest_label: string | null;
  treatment_id: string;
  room_id: string;
  therapist_id: string | null;
  therapist_ids?: [string, string];
  starts_at: string;
};

export type BookingPayload = {
  guest_name: string;
  guest_email: string | null;
  guest_phone: string | null;
  guest_stay_ref: string | null;
  notes: string | null;
  payment: (typeof PAYMENTS)[number];
  source: (typeof SOURCES)[number];
  package_id: string | null;
  voucher_code: string | null;
  voucher_override: boolean;
  lines: BookingPayloadLine[];
};

/** What is wrong with the form; `key` names a message under spa.bookings.errors. */
export type BookingErrorKey =
  | "guestName"
  | "email"
  | "phone"
  | "stayRef"
  | "roomCharge"
  | "notes"
  | "lines"
  | "line"
  | "couples"
  | "date"
  | "voucher";

export class BookingFormError extends Error {
  constructor(
    readonly key: BookingErrorKey,
    /** 1-based line number, for line errors. */
    readonly line?: number,
  ) {
    super(`Booking form: ${key}${line ? ` (line ${line})` : ""}`);
    this.name = "BookingFormError";
  }
}

const blank = (v: string | undefined | null) => (v ?? "").trim();
const orNull = (v: string | undefined | null) => blank(v) || null;
const uuid = z.uuid();
const isUuid = (v: string) => uuid.safeParse(v).success;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const EMAIL = /^[^@\s]+@[^@\s]+$/;
const isBlankLine = (l: BookingLineForm) =>
  !blank(l.treatmentId) && !blank(l.start) && !blank(l.roomId) && !blank(l.therapistId);

/** Builds the `spa_book_booking` payload, or throws a BookingFormError. Lines keep their order. */
export function buildBookingPayload(form: BookingForm): BookingPayload {
  const guestName = blank(form.guestName);
  if (guestName.length < 1 || guestName.length > 80) throw new BookingFormError("guestName");
  const email = blank(form.guestEmail).toLowerCase() || null;
  if (email && (email.length > 254 || !EMAIL.test(email))) throw new BookingFormError("email");
  const phone = orNull(form.guestPhone);
  if (phone && (phone.length < 5 || phone.length > 30)) throw new BookingFormError("phone");
  const stayRef = orNull(form.stayRef);
  if (stayRef && stayRef.length > 20) throw new BookingFormError("stayRef");
  if (form.payment === "room_charge" && !stayRef) throw new BookingFormError("roomCharge");
  const notes = orNull(form.notes);
  if (notes && notes.length > 500) throw new BookingFormError("notes");
  if (!DATE.test(form.date)) throw new BookingFormError("date");
  const voucher = blank(form.voucherCode).replace(/[\s-]/g, "").toUpperCase() || null;
  if (voucher && !/^[A-Z0-9]{8}$/.test(voucher)) throw new BookingFormError("voucher");
  const packageId = orNull(form.packageId);
  if (packageId && !isUuid(packageId)) throw new BookingFormError("lines");

  const filled = form.lines.filter((l) => !isBlankLine(l));
  if (filled.length < 1 || filled.length > MAX_LINES) throw new BookingFormError("lines");
  const lines = filled.map((l, i): BookingPayloadLine => {
    const n = i + 1;
    const label = orNull(l.guestLabel);
    const therapist = orNull(l.therapistId);
    const start = blank(l.start);
    if (
      !isUuid(blank(l.treatmentId)) ||
      !isUuid(blank(l.roomId)) ||
      !TIME.test(start) ||
      (therapist !== null && !isUuid(therapist)) ||
      (label !== null && label.length > 40)
    ) {
      throw new BookingFormError("line", n);
    }
    const startsAt = londonLocalToIso(`${form.date}T${start}`);
    if (!startsAt) throw new BookingFormError("line", n);
    const line: BookingPayloadLine = {
      guest_label: label,
      treatment_id: blank(l.treatmentId),
      room_id: blank(l.roomId),
      therapist_id: therapist,
      starts_at: startsAt,
    };
    if (l.guests === 2) {
      const second = orNull(l.therapist2Id);
      if (!therapist || !second || !isUuid(second) || second === therapist) {
        throw new BookingFormError("couples", n);
      }
      line.therapist_ids = [therapist, second];
    }
    return line;
  });

  return {
    guest_name: guestName,
    guest_email: email,
    guest_phone: phone,
    guest_stay_ref: stayRef,
    notes,
    payment: form.payment,
    source: form.source,
    package_id: packageId,
    voucher_code: voucher,
    voucher_override: Boolean(voucher && form.voucherOverride),
    lines,
  };
}

/** Reads the booking panel's fields: one value per line for each repeated `line*` name. */
export function bookingFormFromData(fd: FormData): BookingForm {
  const s = (name: string) => {
    const v = fd.get(name);
    return typeof v === "string" ? v : "";
  };
  const all = (name: string) => fd.getAll(name).map((v) => (typeof v === "string" ? v : ""));
  const treatments = all("lineTreatment");
  const [starts, therapists, seconds, rooms, labels, guests] = [
    all("lineStart"),
    all("lineTherapist"),
    all("lineTherapist2"),
    all("lineRoom"),
    all("lineGuest"),
    all("lineGuests"),
  ];
  const payment = s("payment");
  const source = s("source");
  return {
    date: s("date"),
    guestName: s("guestName"),
    guestEmail: s("guestEmail"),
    guestPhone: s("guestPhone"),
    stayRef: s("stayRef"),
    notes: s("notes"),
    payment: (PAYMENTS as readonly string[]).includes(payment)
      ? (payment as BookingForm["payment"])
      : "unpaid",
    source: (SOURCES as readonly string[]).includes(source)
      ? (source as BookingForm["source"])
      : "desk",
    packageId: s("packageId"),
    voucherCode: s("voucherCode"),
    voucherOverride: s("voucherOverride") === "on",
    lines: treatments.slice(0, MAX_LINES + 5).map((treatmentId, i) => ({
      treatmentId,
      start: starts[i] ?? "",
      therapistId: therapists[i] ?? "",
      therapist2Id: seconds[i] ?? "",
      roomId: rooms[i] ?? "",
      guestLabel: labels[i] ?? "",
      guests: guests[i] === "2" ? 2 : 1,
    })),
  };
}

/**
 * What the booking page makes of the `spa_booking_contact` call. A permission refusal (42501:
 * the viewer has spa.book, but not in the department this booking is in) means no contact
 * details to show, not a broken page; any other error is a failure.
 */
export function contactOutcome<T>(res: { data: T | null; error: { code?: string } | null }): {
  contact: T | null;
  failed: boolean;
} {
  if (res.error) return { contact: null, failed: res.error.code !== "42501" };
  return { contact: res.data ?? null, failed: false };
}
