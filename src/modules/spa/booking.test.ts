import { describe, expect, it } from "vitest";
import {
  appointmentWord,
  BOOKING_STATUSES,
  BOOKING_WORDS,
  BookingFormError,
  bookingFormFromData,
  bookingWord,
  buildBookingPayload,
  contactOutcome,
  isErasedGuest,
  isRoomCharge,
  quarterHourSlots,
  wordFilter,
  type BookingForm,
} from "./booking";

const T1 = "11111111-1111-4111-8111-111111111111";
const T2 = "22222222-2222-4222-8222-222222222222";
const T3 = "33333333-3333-4333-8333-333333333333";
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ROOM = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const PKG = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

function form(over: Partial<BookingForm> = {}): BookingForm {
  return {
    date: "2026-12-22",
    guestName: "Ada Lovelace",
    payment: "unpaid",
    source: "desk",
    lines: [{ treatmentId: T1, start: "10:00", therapistId: A, roomId: ROOM, guests: 1 }],
    ...over,
  };
}

describe("buildBookingPayload", () => {
  it("turns the form into the database payload with London start times", () => {
    const p = buildBookingPayload(form());
    expect(p.guest_name).toBe("Ada Lovelace");
    expect(p.guest_email).toBeNull();
    expect(p.package_id).toBeNull();
    expect(p.lines).toEqual([
      {
        guest_label: null,
        treatment_id: T1,
        room_id: ROOM,
        therapist_id: A,
        starts_at: "2026-12-22T10:00:00.000Z",
      },
    ]);
  });

  it("gives a couples line two therapists", () => {
    const p = buildBookingPayload(
      form({
        lines: [
          {
            treatmentId: T1,
            start: "14:30",
            therapistId: A,
            therapist2Id: B,
            roomId: ROOM,
            guests: 2,
          },
        ],
      }),
    );
    expect(p.lines[0].therapist_ids).toHaveLength(2);
    expect(p.lines[0].therapist_ids).toEqual([A, B]);
  });

  it("refuses a couples line with one therapist or the same one twice", () => {
    const line = {
      treatmentId: T1,
      start: "14:30",
      therapistId: A,
      roomId: ROOM,
      guests: 2 as const,
    };
    expect(() => buildBookingPayload(form({ lines: [line] }))).toThrow(BookingFormError);
    expect(() => buildBookingPayload(form({ lines: [{ ...line, therapist2Id: A }] }))).toThrow(
      BookingFormError,
    );
  });

  it("keeps package lines in the order given", () => {
    const p = buildBookingPayload(
      form({
        packageId: PKG,
        lines: [T3, T1, T2].map((id, i) => ({
          treatmentId: id,
          start: `1${i}:00`,
          therapistId: A,
          roomId: ROOM,
          guests: 1 as const,
        })),
      }),
    );
    expect(p.package_id).toBe(PKG);
    expect(p.lines.map((l) => l.treatment_id)).toEqual([T3, T1, T2]);
  });

  it("leaves out blank lines and refuses a booking with none", () => {
    const blank = { treatmentId: "", start: "", roomId: "", guests: 1 as const };
    expect(buildBookingPayload(form({ lines: [...form().lines, blank] })).lines).toHaveLength(1);
    expect(() => buildBookingPayload(form({ lines: [blank] }))).toThrow(BookingFormError);
  });

  it("refuses an empty guest name", () => {
    expect(() => buildBookingPayload(form({ guestName: "   " }))).toThrow(BookingFormError);
    try {
      buildBookingPayload(form({ guestName: "" }));
    } catch (e) {
      expect((e as BookingFormError).key).toBe("guestName");
    }
  });

  it("takes email as optional but checks it when given", () => {
    expect(buildBookingPayload(form({ guestEmail: "" })).guest_email).toBeNull();
    expect(buildBookingPayload(form({ guestEmail: " Ada@Example.com " })).guest_email).toBe(
      "ada@example.com",
    );
    expect(() => buildBookingPayload(form({ guestEmail: "not an email" }))).toThrow(
      BookingFormError,
    );
  });

  it("needs a stay reference to charge the room", () => {
    expect(() => buildBookingPayload(form({ payment: "room_charge" }))).toThrow(BookingFormError);
    expect(
      buildBookingPayload(form({ payment: "room_charge", stayRef: "214" })).guest_stay_ref,
    ).toBe("214");
  });

  it("sends a thermal session with no therapist", () => {
    const p = buildBookingPayload(
      form({
        lines: [{ treatmentId: T2, start: "09:00", therapistId: "", roomId: ROOM, guests: 1 }],
      }),
    );
    expect(p.lines[0].therapist_id).toBeNull();
  });

  it("reads the panel's repeated line fields in order", () => {
    const fd = new FormData();
    fd.set("date", "2026-12-22");
    fd.set("guestName", "Ada");
    fd.set("payment", "nonsense");
    for (const [tr, th2, g] of [
      [T1, "", "1"],
      [T2, B, "2"],
    ]) {
      fd.append("lineTreatment", tr);
      fd.append("lineStart", "10:00");
      fd.append("lineTherapist", A);
      fd.append("lineTherapist2", th2);
      fd.append("lineRoom", ROOM);
      fd.append("lineGuest", "");
      fd.append("lineGuests", g);
    }
    const f = bookingFormFromData(fd);
    expect(f.payment).toBe("unpaid");
    expect(f.lines.map((l) => [l.treatmentId, l.guests])).toEqual([
      [T1, 1],
      [T2, 2],
    ]);
    expect(buildBookingPayload(f).lines[1].therapist_ids).toEqual([A, B]);
  });
});

describe("isErasedGuest", () => {
  it("treats the erase/purge mark and a missing name as erased", () => {
    expect(isErasedGuest("—")).toBe(true);
    expect(isErasedGuest(null)).toBe(true);
    expect(isErasedGuest("Ada Lovelace")).toBe(false);
  });
});

describe("isRoomCharge", () => {
  it("is a whole room charge or the room-charge balance of a part-voucher booking", () => {
    expect(isRoomCharge({ payment: "room_charge", balance_method: null })).toBe(true);
    expect(isRoomCharge({ payment: "mixed", balance_method: "room_charge" })).toBe(true);
    expect(isRoomCharge({ payment: "mixed", balance_method: "desk" })).toBe(false);
    expect(isRoomCharge({ payment: "voucher", balance_method: null })).toBe(false);
  });
});

describe("contactOutcome", () => {
  it("passes contact details through", () => {
    const data = { guest_email: "a@example.test", guest_phone: null, notes: null };
    expect(contactOutcome({ data, error: null })).toEqual({ contact: data, failed: false });
  });

  it("treats a permission refusal (spa.book in another department) as no contact details", () => {
    expect(contactOutcome({ data: null, error: { code: "42501" } })).toEqual({
      contact: null,
      failed: false,
    });
  });

  it("reports any other error as a failure", () => {
    expect(contactOutcome({ data: null, error: { code: "57014" } })).toEqual({
      contact: null,
      failed: true,
    });
  });
});

describe("quarterHourSlots", () => {
  const every5 = (from: string, count: number) =>
    Array.from({ length: count }, (_, i) => ({
      starts_at: new Date(Date.parse(from) + i * 300_000).toISOString(),
    }));

  it("keeps the last free time of a long day instead of cutting the evening off", () => {
    const day = every5("2026-12-22T09:00:00Z", 121);
    const out = quarterHourSlots(day);
    expect(out).toHaveLength(41);
    expect(out[0].starts_at).toBe("2026-12-22T09:00:00.000Z");
    expect(out.at(-1)?.starts_at).toBe("2026-12-22T19:00:00.000Z");
  });

  it("keeps the first free time of a quarter that is only free part way through", () => {
    const out = quarterHourSlots(every5("2026-12-22T10:05:00Z", 3));
    expect(out.map((s) => s.starts_at.slice(11, 16))).toEqual(["10:05", "10:15"]);
  });
});

describe("the words staff read", () => {
  it("says Booked until the guest confirms, then Confirmed, then Checked in", () => {
    const at = "2026-12-22T09:00:00Z";
    expect(bookingWord({ status: "confirmed", confirmed_at: null })).toBe("booked");
    expect(bookingWord({ status: "confirmed", confirmed_at: at })).toBe("confirmed");
    expect(bookingWord({ status: "checked_in", confirmed_at: at })).toBe("checked_in");
    expect(bookingWord({ status: "requested", confirmed_at: null })).toBe("requested");
    expect(bookingWord({ status: "cancelled", confirmed_at: at })).toBe("cancelled");
    expect(appointmentWord("booked", null)).toBe("booked");
    expect(appointmentWord("booked", at)).toBe("confirmed");
    expect(appointmentWord("completed", at)).toBe("completed");
  });

  it("filters by the same words", () => {
    for (const status of BOOKING_STATUSES)
      for (const confirmed_at of [null, "2026-12-22T09:00:00Z"])
        for (const word of BOOKING_WORDS) {
          const f = wordFilter(word);
          const matches =
            f.status === status &&
            (f.confirmed === undefined || f.confirmed === (confirmed_at !== null));
          expect(matches).toBe(bookingWord({ status, confirmed_at }) === word);
        }
  });
});
