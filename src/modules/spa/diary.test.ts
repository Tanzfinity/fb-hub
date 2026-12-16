import { describe, expect, it } from "vitest";
import {
  chipIsCompact,
  chipShowsTreatment,
  diaryColumns,
  isIdle,
  londonTime,
  slotTop,
  type DiaryAppointment,
} from "./diary";

const appt = (over: Partial<DiaryAppointment>): DiaryAppointment => ({
  id: "a",
  starts_at: "2030-06-03T09:00:00+00:00",
  ends_at: "2030-06-03T10:00:00+00:00",
  status: "booked",
  source: "manual",
  clash: false,
  therapist_id: "t1",
  room_id: "r1",
  treatment_id: "x",
  unmapped_code: null,
  guest_name: "Guest",
  ...over,
});

describe("slotTop", () => {
  it("places a slot by minutes from the start of the day", () => {
    expect(slotTop("10:30", "08:00", 2)).toBe(300);
    expect(slotTop("08:00", "08:00", 2)).toBe(0);
    expect(slotTop("07:30", "08:00", 2)).toBe(0);
  });
});

describe("isIdle", () => {
  it("closes after the idle minutes, not before", () => {
    expect(isIdle(0, 600_000, 10)).toBe(true);
    expect(isIdle(0, 599_999, 10)).toBe(false);
  });
});

describe("londonTime", () => {
  it("shows UTC times in London time, 24-hour", () => {
    expect(londonTime("2030-06-03T09:00:00+00:00")).toBe("10:00");
    expect(londonTime("2030-01-03T09:05:00+00:00")).toBe("09:05");
  });
});

describe("diaryColumns", () => {
  const people = [
    { id: "t1", name: "Ann" },
    { id: "t2", name: "Bea" },
  ];
  const rooms = [{ id: "r1", name: "Room 1" }];

  it("groups by therapist, keeping a column for each and an Unassigned column only when needed", () => {
    const cols = diaryColumns(
      [appt({ id: "a" }), appt({ id: "b", therapist_id: null, source: "integration" })],
      "therapist",
      { therapists: people, rooms },
    );
    expect(cols.map((c) => c.id)).toEqual(["t1", "t2", null]);
    expect(cols[0].appointments.map((a) => a.id)).toEqual(["a"]);
    expect(cols[1].appointments).toEqual([]);
    expect(cols[2].appointments.map((a) => a.id)).toEqual(["b"]);
  });

  it("groups by room and sorts each column by start", () => {
    const cols = diaryColumns(
      [
        appt({ id: "late", starts_at: "2030-06-03T12:00:00+00:00" }),
        appt({ id: "early", starts_at: "2030-06-03T08:00:00+00:00" }),
      ],
      "room",
      { therapists: people, rooms },
    );
    expect(cols.map((c) => c.id)).toEqual(["r1"]);
    expect(cols[0].appointments.map((a) => a.id)).toEqual(["early", "late"]);
  });
});

describe("chipIsCompact", () => {
  it("puts time and guest on one line when three lines would not fit", () => {
    expect(chipIsCompact(15, 1.2)).toBe(true);
    expect(chipIsCompact(30, 1.2)).toBe(true);
    expect(chipIsCompact(45, 1.2)).toBe(true);
  });
  it("keeps the stacked layout for longer bookings", () => {
    expect(chipIsCompact(50, 1.2)).toBe(false);
    expect(chipIsCompact(60, 1.2)).toBe(false);
  });
});

describe("chipShowsTreatment", () => {
  it("hides the treatment line when only one line fits (15 minutes)", () => {
    expect(chipShowsTreatment(15, 1.2)).toBe(false);
  });
  it("shows it from 30 minutes", () => {
    expect(chipShowsTreatment(30, 1.2)).toBe(true);
    expect(chipShowsTreatment(60, 1.2)).toBe(true);
  });
});
