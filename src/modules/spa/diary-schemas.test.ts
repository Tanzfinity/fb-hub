import { describe, expect, it } from "vitest";
import {
  guestTotal,
  londonInstant,
  moveGroupSchema,
  parseBlockForm,
  parseBookManyForm,
  roomsFor,
  toggleAll,
  type FormRoom,
  type ThermalTreatment,
} from "./diary-schemas";

const id = (n: number) => `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`;
type Fields = Record<string, string | string[]>;
function form(fields: Fields) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields))
    for (const x of Array.isArray(v) ? v : [v]) fd.append(k, x);
  return fd;
}
const block: Fields = {
  locationId: id(1),
  rooms: [id(2), id(3)],
  therapists: [id(4)],
  date: "2026-12-22",
  from: "14:00",
  to: "15:30",
  reason: "  Deep clean ",
};
const many: Fields = {
  locationId: id(1),
  treatmentId: id(2),
  roomId: id(3),
  date: "2026-07-01",
  start: "10:00",
  guestName: ["Ada", " Bo "],
  guests: ["2", "1"],
  payment: ["room_charge", "unpaid"],
  stayRef: ["101", ""],
};
const blockKey = (over: Fields) => {
  const r = parseBlockForm(form({ ...block, ...over }));
  return r.ok ? "ok" : r.problem === "invalid" ? "invalid" : r.problem.key;
};
const manyProblem = (over: Fields) => {
  const r = parseBookManyForm(form({ ...many, ...over }));
  return r.ok ? "ok" : r.problem;
};

describe("parseBlockForm", () => {
  it("reads rooms and therapists, London times and a trimmed reason", () => {
    expect(parseBlockForm(form(block))).toEqual({
      ok: true,
      value: {
        locationId: id(1),
        rooms: [id(2), id(3)],
        therapists: [id(4)],
        startsAt: "2026-12-22T14:00:00.000Z",
        endsAt: "2026-12-22T15:30:00.000Z",
        reason: "Deep clean",
        force: false,
      },
    });
  });
  it("only forces when the Block anyway button was pressed", () => {
    for (const [force, want] of [
      ["1", true],
      ["on", false],
      ["", false],
    ] as const) {
      const r = parseBlockForm(form({ ...block, force }));
      expect(r.ok && r.value.force).toBe(want);
    }
  });
  it("takes 00:00 as midnight at the end of the day, in summer time too", () => {
    const r = parseBlockForm(form({ ...block, date: "2026-07-01", from: "18:00", to: "00:00" }));
    expect(r.ok && [r.value.startsAt, r.value.endsAt]).toEqual([
      "2026-07-01T17:00:00.000Z",
      "2026-07-01T23:00:00.000Z",
    ]);
  });
  it("counts a room sent twice once", () => {
    const r = parseBlockForm(form({ ...block, rooms: [id(2), id(2)], therapists: [] }));
    expect(r.ok && r.value.rooms).toEqual([id(2)]);
  });
  it("says what is wrong", () => {
    expect(blockKey({ rooms: [], therapists: [] })).toBe("targets");
    expect(blockKey({ rooms: Array.from({ length: 30 }, (_, i) => id(i + 10)) })).toBe(
      "tooManyTargets",
    );
    expect(blockKey({ rooms: ["not-an-id"] })).toBe("invalid");
    expect(blockKey({ from: "" })).toBe("when");
    expect(blockKey({ date: "2026-02-30" })).toBe("when");
    expect(blockKey({ to: "14:00" })).toBe("endBeforeStart");
    expect(blockKey({ to: "09:00" })).toBe("endBeforeStart");
    expect(blockKey({ reason: "x".repeat(81) })).toBe("reason");
    expect(blockKey({ date: "2027-03-28", from: "01:30", to: "03:00" })).toBe("noSuchTime");
  });
});

describe("parseBookManyForm", () => {
  it("makes one booking a row, in order", () => {
    expect(parseBookManyForm(form(many))).toEqual({
      ok: true,
      value: {
        locationId: id(1),
        treatmentId: id(2),
        roomId: id(3),
        startsAt: "2026-07-01T09:00:00.000Z",
        bookings: [
          { guest_name: "Ada", guests: 2, guest_stay_ref: "101", payment: "room_charge" },
          { guest_name: "Bo", guests: 1, guest_stay_ref: null, payment: "unpaid" },
        ],
      },
    });
  });
  it("names the row with the problem and never drops a row quietly", () => {
    expect(manyProblem({ guestName: ["Ada", ""] })).toEqual({ key: "guestName", row: 2 });
    for (const bad of ["0", "21", "1.5", "-1", "", "two"])
      expect(manyProblem({ guests: ["2", bad] })).toEqual({ key: "guests", row: 2 });
    expect(manyProblem({ guests: ["2"] })).toEqual({ key: "guests", row: 2 });
    expect(manyProblem({ stayRef: ["x".repeat(21), ""] })).toEqual({ key: "stayRef", row: 1 });
  });
  it("takes the three ways to pay and never guesses one", () => {
    for (const payment of ["unpaid", "desk", "room_charge"])
      expect(manyProblem({ payment: [payment, "desk"] })).toBe("ok");
    for (const bad of ["", "card", "voucher"])
      expect(manyProblem({ payment: ["desk", bad] })).toEqual({ key: "payment", row: 2 });
    expect(manyProblem({ payment: ["desk"] })).toEqual({ key: "payment", row: 2 });
  });
  it("needs the room or stay only for a room charge", () => {
    const stayRef = ["", " "];
    expect(manyProblem({ payment: ["desk", "room_charge"], stayRef })).toEqual({
      key: "stayNeeded",
      row: 2,
    });
    expect(manyProblem({ payment: ["desk", "unpaid"], stayRef })).toBe("ok");
  });
  it("keeps to 20 bookings and 40 guests", () => {
    const rows = (n: number, guests: string) => ({
      guestName: Array.from({ length: n }, (_, i) => `G${i}`),
      guests: Array.from({ length: n }, () => guests),
      payment: Array.from({ length: n }, () => "unpaid"),
      stayRef: Array.from({ length: n }, () => ""),
    });
    expect(manyProblem(rows(20, "2"))).toBe("ok");
    expect(manyProblem(rows(21, "1"))).toEqual({ key: "rows" });
    expect(manyProblem(rows(3, "14"))).toEqual({ key: "tooManyGuests" });
    expect(manyProblem(rows(0, "1"))).toEqual({ key: "rows" });
  });
  it("asks for the session, room and time", () => {
    expect(manyProblem({ treatmentId: "" })).toEqual({ key: "treatment" });
    expect(manyProblem({ roomId: "" })).toEqual({ key: "room" });
    expect(manyProblem({ start: "25:00" })).toEqual({ key: "when" });
    expect(manyProblem({ locationId: "x" })).toBe("invalid");
  });
});

describe("moveGroupSchema", () => {
  const seen = [
    { id: id(1), startsAt: "2026-12-22T09:00:00+00:00", therapistId: null, roomId: id(2) },
  ];
  const move = { appointmentId: id(1), therapistId: null, roomId: id(2), seen };
  it("takes the database's own time format and no therapist", () => {
    for (const startsAt of ["2026-12-22T10:00:00+00:00", "2026-12-22T10:00:00.000Z"])
      expect(moveGroupSchema.safeParse({ ...move, startsAt }).success).toBe(true);
  });
  it("refuses a time with no zone", () => {
    for (const startsAt of ["2026-12-22T10:00", "2026-12-22T10:00:00", "10:00"])
      expect(moveGroupSchema.safeParse({ ...move, startsAt }).success).toBe(false);
  });
});

describe("helpers", () => {
  it("refuses a time the clocks skip and keeps the repeated hour", () => {
    expect(londonInstant("2027-03-28", "01:30")).toBeNull();
    expect(londonInstant("2027-03-28", "02:30")).toBe("2027-03-28T01:30:00.000Z");
    expect(londonInstant("2026-10-25", "01:30")).not.toBeNull();
  });
  it("adds up only usable guest numbers", () => {
    expect(guestTotal([{ guests: "2" }, { guests: "" }, { guests: "-3" }, { guests: "4" }])).toBe(
      6,
    );
  });
  it("turns a quick choice on, then off, and leaves the rest", () => {
    expect(toggleAll(["x", "a"], ["a", "b"])).toEqual(["x", "a", "b"]);
    expect(toggleAll(["x", "a", "b"], ["a", "b"])).toEqual(["x"]);
  });
  it("offers rooms by kind, never by name, thermal first", () => {
    const rooms: FormRoom[] = [
      { id: "1", name: "Thermal suite", kind: "treatment" },
      { id: "2", name: "The Grotto", kind: "thermal" },
    ];
    const tr = (roomKinds: string[]): ThermalTreatment => ({
      id: "t",
      name: "Steam",
      minutes: 60,
      needsTherapist: false,
      roomKinds,
    });
    expect(roomsFor(tr(["thermal"]), rooms).map((r) => r.id)).toEqual(["2"]);
    expect(roomsFor(tr([]), rooms).map((r) => r.id)).toEqual(["2", "1"]);
  });
});
