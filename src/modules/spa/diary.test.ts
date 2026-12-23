import { describe, expect, it } from "vitest";
import {
  applyMove,
  areaProblem,
  assignLanes,
  bookingTone,
  blockEdges,
  blockTimes,
  coveredBlocks,
  canMove,
  closedBands,
  compactHeights,
  dayMinutes,
  diaryCards,
  diaryColumns,
  dropPlace,
  isIdle,
  isSharedRoom,
  londonSlotIso,
  keepNotes,
  londonTime,
  movedStart,
  moveGroup,
  overlaps,
  placesUsed,
  seenGroup,
  slotTop,
  startsOn,
  startsWithin,
  undoState,
  type DiaryAppointment,
  type DiaryBlock,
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
  booking_id: "b1",
  turnover_minutes: 0,
  confirmed: false,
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

describe("bookingTone", () => {
  it.each([
    ["booked", false, "booked"],
    ["booked", true, "confirmed"],
    ["checked_in", true, "checked_in"],
    ["completed", true, "completed"],
    ["cancelled", true, "cancelled"],
    ["no_show", false, "no_show"],
  ] as const)("%s, confirmed %s: %s", (status, confirmed, tone) => {
    expect(bookingTone({ status, confirmed })).toBe(tone);
  });
});

const DAY = "2030-01-07";
const THERMAL = { id: "spa", name: "Thermal suite", kind: "thermal" as const, capacity: 8 };
const LISTS = {
  therapists: [{ id: "t1", name: "Ann" }],
  rooms: [{ id: "r1", name: "Room 1", kind: "treatment" as const, capacity: 1 }, THERMAL],
  treatments: [
    { id: "x", name: "Massage", needsTherapist: true },
    { id: "session", name: "Thermal session", needsTherapist: false },
  ],
};
const thermal = (over: Partial<DiaryAppointment> = {}) =>
  appt({
    therapist_id: null,
    room_id: "spa",
    treatment_id: "session",
    starts_at: `${DAY}T10:00:00Z`,
    ends_at: `${DAY}T12:00:00Z`,
    ...over,
  });

describe("diaryColumns with a thermal suite", () => {
  const names = (list: DiaryAppointment[], by: "therapist" | "room" = "therapist") =>
    diaryColumns(list, by, LISTS).map((c) => [c.kind, c.name, c.appointments.length]);

  it("always shows the thermal suite next to the therapists, never under Not assigned", () => {
    expect(names([])).toEqual([
      ["therapist", "Ann", 0],
      ["room", "Thermal suite", 0],
    ]);
    expect(names([thermal()])).toEqual([
      ["therapist", "Ann", 0],
      ["room", "Thermal suite", 1],
    ]);
  });
  it("gives another room a column only for bookings that need no therapist", () => {
    expect(names([thermal({ room_id: "r1" })])[1]).toEqual(["room", "Room 1", 1]);
  });
  it("still puts a treatment that needs a therapist under Not assigned", () => {
    expect(names([appt({ therapist_id: null })]).at(-1)).toEqual(["none", null, 1]);
  });
  it("shows every room by room", () => {
    expect(names([thermal()], "room").map((c) => c[1])).toEqual(["Room 1", "Thermal suite"]);
  });
});

describe("diaryCards", () => {
  it("joins the guests of one booking at one time, and keeps other bookings apart", () => {
    const cards = diaryCards([
      thermal({ id: "a" }),
      thermal({ id: "b", clash: true }),
      thermal({ id: "c", booking_id: "b2" }),
      thermal({ id: "d", starts_at: `${DAY}T11:00:00Z` }),
      thermal({ id: "e", status: "checked_in" }),
    ]);
    expect(cards.map((c) => [c.lead.id, c.guests, c.clash])).toEqual([
      ["a", 2, true],
      ["c", 1, false],
      ["d", 1, false],
      ["e", 1, false],
    ]);
  });
});

describe("placesUsed", () => {
  it("counts guests at each moment, with the room's turnover, and not cancelled ones", () => {
    const list = [
      thermal({ id: "a" }),
      thermal({ id: "b", starts_at: `${DAY}T11:00:00Z`, ends_at: `${DAY}T13:00:00Z` }),
      thermal({
        id: "c",
        starts_at: `${DAY}T15:00:00Z`,
        ends_at: `${DAY}T16:00:00Z`,
        turnover_minutes: 10,
      }),
      thermal({ id: "off", status: "cancelled" }),
      appt({ id: "other", starts_at: `${DAY}T10:00:00Z`, ends_at: `${DAY}T12:00:00Z` }),
    ];
    expect(placesUsed(list, "spa", DAY)).toEqual([
      { from: 600, to: 660, used: 1 },
      { from: 660, to: 720, used: 2 },
      { from: 720, to: 780, used: 1 },
      { from: 900, to: 970, used: 1 },
    ]);
  });
  it("joins back-to-back periods with the same number", () => {
    const list = [
      thermal({ id: "a" }),
      thermal({ id: "b", starts_at: `${DAY}T12:00:00Z`, ends_at: `${DAY}T13:00:00Z` }),
    ];
    expect(placesUsed(list, "spa", DAY)).toEqual([{ from: 600, to: 780, used: 1 }]);
  });
  it("is for thermal suites and rooms for more than a couple", () => {
    expect(
      [THERMAL, { ...LISTS.rooms[0], capacity: 2 }, { ...LISTS.rooms[0], capacity: 6 }].map(
        isSharedRoom,
      ),
    ).toEqual([true, false, true]);
  });
});

describe("compactHeights", () => {
  const heights = (boxes: { id: string; top: number; height: number }[], limit = 1000) =>
    compactHeights(boxes, limit);
  it("leaves a booking of 44 px or more at its true length", () => {
    expect(heights([{ id: "a", top: 0, height: 48 }]).get("a")).toBe(48);
  });
  it("grows a short booking to 44 px when nothing follows straight after it", () => {
    const h = heights([
      { id: "a", top: 0, height: 24 },
      { id: "b", top: 48, height: 48 },
    ]);
    expect(h.get("a")).toBe(44);
  });
  it("grows only as far as the next booking, and never below 24 px", () => {
    const h = heights([
      { id: "later", top: 36, height: 24 },
      { id: "short", top: 0, height: 24 },
      { id: "tiny", top: 200, height: 8 },
      { id: "next", top: 208, height: 48 },
    ]);
    expect([h.get("short"), h.get("later"), h.get("tiny")]).toEqual([36, 44, 24]);
  });
  it("does not let a clash stop a booking growing: they sit side by side", () => {
    const h = heights([
      { id: "a", top: 0, height: 24 },
      { id: "b", top: 16, height: 48 },
    ]);
    expect(h.get("a")).toBe(44);
  });
  it("stays inside the day", () => {
    expect(heights([{ id: "a", top: 60, height: 24 }], 90).get("a")).toBe(30);
    expect(heights([{ id: "a", top: 0, height: 500 }], 90).get("a")).toBe(90);
  });
});

describe("assignLanes", () => {
  it("reuses a lane once the earlier booking has ended", () => {
    const { lane, count } = assignLanes([
      { id: "a", top: 0, height: 60 },
      { id: "b", top: 30, height: 60 },
      { id: "c", top: 60, height: 60 },
    ]);
    expect([count, lane.get("a"), lane.get("b"), lane.get("c")]).toEqual([2, 0, 1, 0]);
  });
  it("gives a booking on its own the full width, whatever the busiest time needs", () => {
    const { lanes, count } = assignLanes([
      { id: "a", top: 0, height: 60 },
      { id: "b", top: 0, height: 60 },
      { id: "c", top: 0, height: 60 },
      { id: "d", top: 100, height: 60 },
    ]);
    expect([count, lanes.get("a"), lanes.get("d")]).toEqual([3, 3, 1]);
  });
});

describe("movedStart", () => {
  it("adds the movement, in quarter hours, to the booking's own start", () => {
    expect(movedStart(600, 22, 60, 480, 1200)).toBe(615);
    expect(movedStart(600, -23, 60, 480, 1200)).toBe(570);
    expect(movedStart(605, 31, 60, 480, 1200)).toBe(635);
  });
  it("never changes the time for a press or a sideways nudge", () => {
    expect(movedStart(605, 0, 60, 480, 1200)).toBe(605);
    expect(movedStart(605, 7, 60, 480, 1200)).toBe(605);
    expect(movedStart(605, -7, 60, 480, 1200)).toBe(605);
    // Started before the hours shown (the phone panel), or runs past them.
    expect(movedStart(750, 0, 90, 780, 1200)).toBe(750);
    expect(movedStart(1170, 3, 60, 480, 1200)).toBe(1170);
  });
  it("stays inside the hours shown once it has moved", () => {
    expect(movedStart(600, -300, 60, 480, 1200)).toBe(480);
    expect(movedStart(605, -300, 60, 480, 1200)).toBe(485);
    expect(movedStart(600, 900, 50, 480, 1200)).toBe(1140);
  });
  it("never goes the other way for a booking that starts before the hours shown", () => {
    expect(movedStart(750, -60, 90, 780, 1200)).toBe(750);
    expect(movedStart(750, 60, 90, 780, 1200)).toBe(810);
  });
});

describe("undoState", () => {
  const put = { therapistId: "t1", roomId: "r1", startsAt: "2030-06-03T10:00:00.000Z" };
  const there = {
    booking_id: "b",
    starts_at: "2030-06-03T10:00:00+00:00",
    ends_at: "2030-06-03T11:00:00+00:00",
  };
  it("offers Undo while the booking is where this person put it", () => {
    expect(undoState([appt(there)], { id: "a", ids: ["a"], put })).toBe("ok");
  });
  it("offers it for guests who moved together", () => {
    const list = [appt(there), appt({ ...there, id: "b", therapist_id: "t2" })];
    expect(undoState(list, { id: "a", ids: ["a", "b"], put })).toBe("ok");
  });
  it("does not when the booking joined guests who were already there", () => {
    const list = [appt(there), appt({ ...there, id: "b", therapist_id: "t2" })];
    expect(undoState(list, { id: "a", ids: ["a"], put })).toBe("joined");
  });
  it("does not after somebody else has moved it on", () => {
    for (const over of [
      { starts_at: "2030-06-03T15:00:00+00:00" },
      { therapist_id: "t2" },
      { room_id: "r2" },
    ])
      expect(undoState([appt({ ...there, ...over })], { id: "a", ids: ["a"], put })).toBe(
        "movedOn",
      );
  });
  it("does not when it has left the diary or can no longer be moved", () => {
    expect(undoState([], { id: "a", ids: ["a"], put })).toBe("gone");
    expect(undoState([appt({ ...there, status: "cancelled" })], { id: "a", ids: ["a"], put })).toBe(
      "gone",
    );
  });
});

describe("seenGroup", () => {
  it("says where every guest who moves was on the screen", () => {
    const list = [
      appt({}),
      appt({ id: "b", therapist_id: "t2" }),
      appt({ id: "c", room_id: "r2" }),
    ];
    expect(seenGroup(list, list[0])).toEqual([
      { id: "a", startsAt: "2030-06-03T09:00:00+00:00", therapistId: "t1", roomId: "r1" },
      { id: "b", startsAt: "2030-06-03T09:00:00+00:00", therapistId: "t2", roomId: "r1" },
    ]);
  });
  it("keeps the place the booking had when it was picked up, whatever has been read since", () => {
    const now = appt({ starts_at: "2030-06-03T14:00:00+00:00" });
    expect(seenGroup([now], appt({}))[0].startsAt).toBe("2030-06-03T09:00:00+00:00");
    expect(seenGroup([], appt({}))).toHaveLength(1);
  });
});

describe("coveredBlocks", () => {
  const block = (over: Partial<DiaryBlock>): DiaryBlock => ({
    id: "k",
    room_id: null,
    therapist_id: "t1",
    starts_at: "2030-06-03T09:30:00+00:00",
    ends_at: "2030-06-03T11:00:00+00:00",
    reason: null,
    ...over,
  });
  const ids = (blocks: DiaryBlock[], list: DiaryAppointment[] = [appt({})]) => [
    ...coveredBlocks(blocks, diaryColumns(list, "therapist", LISTS)),
  ];
  it("finds a block that lies under a booking in its own column", () => {
    expect(ids([block({})])).toEqual(["k"]);
  });
  it("leaves a block with nothing over it, or in another column", () => {
    expect(ids([block({ starts_at: "2030-06-03T10:00:00+00:00" })])).toEqual([]);
    expect(ids([block({ therapist_id: "t2" })])).toEqual([]);
    expect(ids([block({})], [])).toEqual([]);
  });
});

describe("startsOn", () => {
  it("knows a booking that began the evening before", () => {
    const late = appt({ starts_at: "2027-01-26T23:15:00+00:00", ends_at: "2027-01-27T00:15:00Z" });
    expect(startsOn(late, "2027-01-26")).toBe(true);
    expect(startsOn(late, "2027-01-27")).toBe(false);
    // 23:30 UTC in summer is half past midnight in London, on the next day.
    expect(startsOn(appt({ starts_at: "2027-06-01T23:30:00Z" }), "2027-06-02")).toBe(true);
  });
});

type DiaryNote = { tone: "info" | "danger"; text: string };
describe("keepNotes", () => {
  const refusal: DiaryNote = { tone: "danger", text: "A was not moved." };
  const moved: DiaryNote = { tone: "info", text: "B moved." };
  it("keeps a refusal when another move succeeds or starts", () => {
    expect(keepNotes([refusal], moved)).toEqual([refusal, moved]);
    expect(keepNotes([refusal, moved])).toEqual([refusal]);
  });
  it("keeps only the latest success, and every different refusal", () => {
    const other: DiaryNote = { tone: "danger", text: "C was not moved." };
    expect(keepNotes([moved], { ...moved, text: "D moved." })).toEqual([
      { ...moved, text: "D moved." },
    ]);
    expect(keepNotes([refusal], other)).toEqual([refusal, other]);
  });
  it("shows the same refusal once", () => {
    expect(keepNotes([refusal], { ...refusal })).toEqual([refusal]);
  });
});

describe("startsWithin and overlaps", () => {
  // The database writes "+00:00" and londonWindow writes ".000Z": compared as times, not text.
  const monday = { start: "2026-12-21T00:00:00.000Z", end: "2026-12-22T00:00:00.000Z" };
  const tuesday = { start: monday.end, end: "2026-12-23T00:00:00.000Z" };
  const midnight = "2026-12-22T00:00:00+00:00";
  it("puts a booking at midnight on its own day only", () => {
    expect(startsWithin({ starts_at: midnight }, monday)).toBe(false);
    expect(startsWithin({ starts_at: midnight }, tuesday)).toBe(true);
  });
  it("shows a block on the days it covers only", () => {
    const early = { starts_at: midnight, ends_at: "2026-12-22T02:00:00+00:00" };
    expect(overlaps(early, monday)).toBe(false);
    expect(overlaps(early, tuesday)).toBe(true);
    const late = { starts_at: "2026-12-21T22:00:00+00:00", ends_at: midnight };
    expect(overlaps(late, monday)).toBe(true);
    expect(overlaps(late, tuesday)).toBe(false);
  });
});

describe("a block that runs past midnight", () => {
  const words = (key: string, { time }: { time: string }) =>
    `${time} ${key === "nextDay" ? "next day" : "the day before"}`;
  const on = (starts_at: string, ends_at: string, day: string) => {
    const b = { starts_at, ends_at };
    const { from, to } = blockTimes(b, day, words);
    return [from, to, dayMinutes(starts_at, day), dayMinutes(ends_at, day)];
  };
  it("says its true times on both days and is drawn inside each", () => {
    const night = ["2026-12-22T22:00:00+00:00", "2026-12-23T02:00:00+00:00"] as const;
    expect(on(...night, "2026-12-22")).toEqual(["22:00", "02:00 next day", 1320, 1440]);
    expect(on(...night, "2026-12-23")).toEqual(["22:00 the day before", "02:00", 0, 120]);
  });
  it("ends at 24:00 on its own day when it ends at midnight", () => {
    const evening = ["2026-07-01T17:00:00Z", "2026-07-01T23:00:00Z"] as const;
    expect(on(...evening, "2026-07-01")).toEqual(["18:00", "24:00", 1080, 1440]);
    expect(blockEdges({ starts_at: evening[0], ends_at: evening[1] }, "2026-07-01")).toEqual({
      before: false,
      after: false,
    });
  });
  it.each([
    ["forward in March", "2027-03-27T22:00:00Z", "2027-03-28T05:00:00Z", "2027-03-27", 7],
    ["back in October", "2027-10-30T21:00:00Z", "2027-10-31T06:00:00Z", "2027-10-30", 9],
  ])("reads the wall clock on the night the clocks go %s", (_, start, end, day, hours) => {
    expect((Date.parse(end) - Date.parse(start)) / 3_600_000).toBe(hours);
    const next = day.replace(/\d\d$/, (d) => String(Number(d) + 1));
    expect(on(start, end, day)).toEqual(["22:00", "06:00 next day", 1320, 1440]);
    expect(on(start, end, next)).toEqual(["22:00 the day before", "06:00", 0, 360]);
  });
  it("stops a drop on either day", () => {
    const block = {
      id: "k",
      room_id: "r1",
      therapist_id: null,
      starts_at: "2026-12-22T22:00:00Z",
      ends_at: "2026-12-23T02:00:00Z",
      reason: null,
    };
    const drop = (start: number, day: string) =>
      areaProblem({ therapistId: null, roomId: "r1" }, start, 60, day, [block], []);
    expect(drop(1275, "2026-12-22")).toBe("blocked");
    expect(drop(1260, "2026-12-22")).toBeNull();
    expect(drop(105, "2026-12-23")).toBe("blocked");
    expect(drop(120, "2026-12-23")).toBeNull();
  });
});

describe("a room or therapist no longer used", () => {
  const lists = {
    therapists: [
      { id: "t1", name: "Ada" },
      { id: "t9", name: "Zoe", gone: true },
    ],
    rooms: [
      { id: "r1", name: "Room 1", kind: "treatment" as const },
      { id: "r9", name: "Old suite", kind: "thermal" as const, gone: true },
    ],
  };
  it("has a column under its own name only while it holds a booking", () => {
    const names = (list: DiaryAppointment[], by: "therapist" | "room") =>
      diaryColumns(list, by, lists).map((c) => c.name);
    expect(names([], "therapist")).toEqual(["Ada"]);
    expect(names([], "room")).toEqual(["Room 1"]);
    expect(names([appt({ therapist_id: "t9" })], "therapist")).toEqual(["Ada", "Zoe"]);
    expect(names([appt({ room_id: "r9" })], "room")).toEqual(["Room 1", "Old suite"]);
  });
  it("takes no bookings, and says so", () => {
    const [, zoe] = diaryColumns([appt({ therapist_id: "t9" })], "therapist", lists);
    expect(dropPlace(appt({}), zoe, "therapist", [])).toEqual({ problem: "gone" });
  });
});

describe("London time on clock-change days", () => {
  it("is GMT before and BST after the change in March, with no 01:30", () => {
    expect(londonSlotIso("2027-03-28", 30)).toBe("2027-03-28T00:30:00.000Z");
    expect(londonSlotIso("2027-03-28", 90)).toBeNull();
    expect(londonSlotIso("2027-03-28", 600)).toBe("2027-03-28T09:00:00.000Z");
  });
  it("is BST before and GMT after the change in October", () => {
    expect(londonSlotIso("2027-10-31", 30)).toBe("2027-10-30T23:30:00.000Z");
    expect(londonSlotIso("2027-10-31", 600)).toBe("2027-10-31T10:00:00.000Z");
  });
  it("reads the same minutes back, and cuts what lies outside the day", () => {
    for (const day of ["2027-03-28", "2027-10-31", "2027-07-01"])
      expect(dayMinutes(londonSlotIso(day, 615)!, day)).toBe(615);
    expect(dayMinutes("2027-07-01T23:30:00Z", "2027-07-01")).toBe(1440);
    expect(dayMinutes("2027-06-30T22:30:00Z", "2027-07-01")).toBe(0);
  });
  it("has no time outside the day", () => {
    expect([londonSlotIso(DAY, -15), londonSlotIso(DAY, 1440)]).toEqual([null, null]);
  });
});

describe("canMove", () => {
  it("is for live bookings made here only", () => {
    expect(
      (["booked", "checked_in", "completed", "cancelled", "no_show"] as const).map((status) =>
        canMove(appt({ status })),
      ),
    ).toEqual([true, true, false, false, false]);
    expect(canMove(appt({ source: "integration" }))).toBe(false);
  });
});

describe("dropPlace", () => {
  const drop = (
    a: DiaryAppointment,
    kind: "therapist" | "room" | "none",
    id: string | null,
    by: "therapist" | "room" = "therapist",
  ) => dropPlace(a, { kind, id }, by, LISTS.treatments);
  it("changes the therapist and keeps the room, or the other way round by room", () => {
    expect(drop(appt({}), "therapist", "t2")).toEqual({ therapistId: "t2", roomId: "r1" });
    expect(drop(appt({}), "room", "r2", "room")).toEqual({ therapistId: "t1", roomId: "r2" });
    expect(drop(thermal(), "room", "r1")).toEqual({ therapistId: null, roomId: "r1" });
  });
  it("says why when the booking cannot go there", () => {
    expect(drop(thermal(), "therapist", "t1")).toEqual({ problem: "noTherapist" });
    expect(drop(appt({}), "room", "spa")).toEqual({ problem: "needsTherapist" });
    expect(drop(appt({}), "none", null)).toEqual({ problem: "notAColumn" });
  });
  it("lets a booking with no therapist change time in its own column", () => {
    expect(drop(appt({ therapist_id: null }), "none", null)).toEqual({
      therapistId: null,
      roomId: "r1",
    });
  });
});

describe("closed and blocked time", () => {
  const hours = [
    { opens: "14:00", closes: "18:00" },
    { opens: "09:00", closes: "12:00" },
  ];
  it("finds the closed bands around the opening hours", () => {
    expect(closedBands(hours, false, 480, 1200)).toEqual([
      [480, 540],
      [720, 840],
      [1080, 1200],
    ]);
    expect(closedBands(null, false, 480, 1200)).toEqual([]);
    expect(closedBands([], false, 480, 1200)).toEqual([[480, 1200]]);
    expect(closedBands(null, true, 480, 1200)).toEqual([[480, 1200]]);
  });
  const block = {
    id: "k",
    room_id: "spa",
    therapist_id: null,
    starts_at: `${DAY}T15:00:00Z`,
    ends_at: `${DAY}T16:00:00Z`,
    reason: "Cleaning",
  };
  const at = (start: number, roomId = "spa") =>
    areaProblem(
      { therapistId: null, roomId },
      start,
      60,
      DAY,
      [block],
      closedBands(hours, false, 480, 1200),
    );
  it("stops a booking that runs into a block or closed time, and not one that only touches it", () => {
    expect(at(855)).toBe("blocked");
    expect(at(840)).toBeNull();
    expect(at(960)).toBeNull();
    expect(at(900, "r1")).toBeNull();
    expect(at(690)).toBe("closed");
  });
});

describe("moving a group", () => {
  const list = [
    appt({ id: "a", therapist_id: "t1" }),
    appt({ id: "b", therapist_id: "t2" }),
    appt({ id: "off", status: "cancelled" }),
    appt({ id: "other", booking_id: "b2" }),
  ];
  it("takes the guests with the same treatment, room and time", () => {
    expect(moveGroup(list, "a").map((a) => a.id)).toEqual(["a", "b"]);
    expect(moveGroup(list, "gone")).toEqual([]);
  });
  it("moves time and room for all, the therapist for the moved guest only", () => {
    const after = applyMove(list, "a", {
      startsAt: "2030-06-03T13:00:00.000Z",
      roomId: "r2",
      therapistId: "t3",
    });
    expect(
      after.map((a) => [
        a.id,
        a.therapist_id,
        a.room_id,
        a.starts_at.slice(11, 16),
        a.ends_at.slice(11, 16),
      ]),
    ).toEqual([
      ["a", "t3", "r2", "13:00", "14:00"],
      ["b", "t2", "r2", "13:00", "14:00"],
      ["off", "t1", "r1", "09:00", "10:00"],
      ["other", "t1", "r1", "09:00", "10:00"],
    ]);
  });
});
