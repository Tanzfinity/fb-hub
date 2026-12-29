import { describe, expect, it } from "vitest";
import {
  breakMinutes,
  entryFlags,
  noShowActions,
  noShows,
  paidMinutes,
  scheduledMinutes,
  type Entry,
  type Shift,
} from "./attendance";

const entry = (over: Partial<Entry> = {}): Entry => ({
  id: "e1",
  membershipId: "p1",
  shiftId: "s1",
  clockInAt: "2026-12-07T09:00:00Z",
  clockOutAt: "2026-12-07T17:00:00Z",
  breakMinutesOverride: null,
  inOutside: false,
  outOutside: false,
  inDistanceM: 20,
  status: "completed",
  ...over,
});
const shift: Shift = {
  id: "s1",
  membershipId: "p1",
  startsAt: "2026-12-07T09:00:00Z",
  endsAt: "2026-12-07T17:00:00Z",
  breakMinutes: 30,
};
const now = "2026-12-07T20:00:00Z";

describe("paid time", () => {
  it("takes breaks off clocked time", () => {
    const breaks = [
      { entryId: "e1", startedAt: "2026-12-07T12:00:00Z", endedAt: "2026-12-07T12:35:00Z" },
    ];
    expect(breakMinutes(entry(), breaks, now)).toBe(35);
    expect(paidMinutes(entry(), breaks, now)).toBe(8 * 60 - 35);
  });

  it("uses a manager's break figure when set, and counts open entries up to now", () => {
    expect(paidMinutes(entry({ breakMinutesOverride: 60 }), [], now)).toBe(7 * 60);
    expect(paidMinutes(entry({ clockOutAt: null }), [], "2026-12-07T10:30:00Z")).toBe(90);
  });

  it("pays nothing for time that nobody clocked out of", () => {
    const open = entry({ clockOutAt: null });
    const brk = [
      { entryId: "e1", startedAt: "2026-12-07T11:00:00Z", endedAt: "2026-12-07T11:20:00Z" },
      { entryId: "e1", startedAt: "2026-12-07T14:00:00Z", endedAt: null },
    ];
    // More than 24 hours open, or left behind when they clocked in again.
    expect(paidMinutes(open, brk, "2026-12-08T09:01:00Z")).toBe(0);
    expect(paidMinutes({ ...open, noClockOut: true }, brk, now)).toBe(0);
    // Only the break that ended is known.
    expect(breakMinutes({ ...open, noClockOut: true }, brk, now)).toBe(20);
    expect(entryFlags({ ...open, noClockOut: true }, brk, shift, now)).toContainEqual({
      kind: "not_clocked_out",
    });
    // Once a manager adds the finish time it is paid like any other.
    expect(paidMinutes(entry({ noClockOut: true }), [], now)).toBe(8 * 60);
  });

  it("works out scheduled minutes", () => {
    expect(scheduledMinutes(shift)).toBe(450);
  });
});

describe("flags", () => {
  const brk = [
    { entryId: "e1", startedAt: "2026-12-07T12:00:00Z", endedAt: "2026-12-07T12:30:00Z" },
  ];

  it("is quiet for an on-time shift with a break", () => {
    expect(entryFlags(entry(), brk, shift, now)).toEqual([]);
  });

  it("flags late, early, overtime and a missed break", () => {
    const kinds = (e: Entry, b = brk) => entryFlags(e, b, shift, now).map((f) => f.kind);
    expect(kinds(entry({ clockInAt: "2026-12-07T09:12:00Z" }))).toEqual(["late"]);
    expect(kinds(entry({ clockOutAt: "2026-12-07T16:30:00Z" }))).toEqual(["early"]);
    expect(kinds(entry({ clockOutAt: "2026-12-07T18:00:00Z" }))).toEqual(["overtime"]);
    expect(kinds(entry(), [])).toEqual(["missed_break"]);
  });

  it("flags a break more than 5 minutes longer than the rota's planned break", () => {
    const long = (end: string) => [
      { entryId: "e1", startedAt: "2026-12-07T12:00:00Z", endedAt: end },
    ];
    // 30 planned: 35 is within the grace, 36 is over by 6.
    expect(entryFlags(entry(), long("2026-12-07T12:35:00Z"), shift, now)).toEqual([]);
    expect(entryFlags(entry(), long("2026-12-07T12:36:00Z"), shift, now)).toEqual([
      { kind: "long_break", minutes: 6 },
    ]);
    // A manager's break figure counts as the break taken.
    expect(
      entryFlags(entry({ breakMinutesOverride: 52 }), [], shift, now).map((f) => f.kind),
    ).toEqual(["long_break"]);
  });

  it("flags clocking away from the property, no matching shift and a forgotten clock-out", () => {
    const kinds = entryFlags(
      entry({
        inOutside: true,
        shiftId: null,
        clockOutAt: null,
        clockInAt: "2026-12-06T09:00:00Z",
      }),
      [],
      undefined,
      now,
    ).map((f) => f.kind);
    expect(kinds).toEqual(["unplanned", "outside", "not_clocked_out"]);
  });
});

describe("no-shows", () => {
  it("lists started shifts with nobody clocked in", () => {
    const later: Shift = {
      ...shift,
      id: "s2",
      startsAt: "2026-12-07T19:50:00Z",
      endsAt: "2026-12-07T23:00:00Z",
    };
    const other: Shift = { ...shift, id: "s3", membershipId: "p2" };
    expect(noShows([shift, later, other], [entry()], now).map((s) => s.id)).toEqual(["s3"]);
  });

  it("does not count someone who clocked in without being matched to the shift", () => {
    expect(noShows([shift], [entry({ shiftId: null })], now)).toEqual([]);
  });

  it("leaves out people already recorded as absent or on leave that day (London date)", () => {
    const other: Shift = { ...shift, id: "s3", membershipId: "p2" };
    const day = shift.startsAt.slice(0, 10);
    expect(
      noShows([shift, other], [], now, [{ membershipId: "p2", startsOn: day, endsOn: day }]).map(
        (s) => s.id,
      ),
    ).toEqual(["s1"]);
    expect(
      noShows([other], [], now, [{ membershipId: "p1", startsOn: day, endsOn: day }]).map(
        (s) => s.id,
      ),
    ).toEqual(["s3"]);
  });
});

describe("what a manager is offered for a shift nobody clocked in for", () => {
  const who = {
    nowIso: now,
    me: "boss",
    canAdd: new Set(["s1"]),
    canRecordFor: new Set(["p1"]),
  };

  it("both actions once the shift is over and the person is theirs", () => {
    expect(noShowActions(shift, who)).toEqual({ worked: true, absence: true });
  });
  it("nothing while the shift is still on", () => {
    expect(noShowActions(shift, { ...who, nowIso: "2026-12-07T12:00:00Z" })).toEqual({
      worked: false,
      absence: false,
    });
  });
  it("nothing for somebody they do not manage", () => {
    expect(noShowActions(shift, { ...who, canAdd: new Set(), canRecordFor: new Set() })).toEqual({
      worked: false,
      absence: false,
    });
  });
  it("only the time for a person lent to them, whose absence belongs to their own manager", () => {
    expect(noShowActions(shift, { ...who, canRecordFor: new Set() })).toEqual({
      worked: true,
      absence: false,
    });
  });
  it("nothing for their own shift", () => {
    expect(noShowActions(shift, { ...who, me: "p1" })).toEqual({ worked: false, absence: false });
  });
});
