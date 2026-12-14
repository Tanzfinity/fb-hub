import { describe, expect, it } from "vitest";
import {
  busyDays,
  canWithdraw,
  groupMyRequests,
  leaveOverlaps,
  needsConfirm,
  oldestOpen,
  parseRecordWarnings,
  requestWindow,
  shiftsDuring,
  teamOverlap,
  type MyRequest,
} from "./logic";

const today = "2026-12-10";
const req = (over: Partial<MyRequest>): MyRequest => ({
  id: "r",
  kind: "leave",
  status: "pending",
  startsOn: "2026-12-20",
  endsOn: "2026-12-21",
  weekday: null,
  startTime: null,
  endTime: null,
  recordedBy: null,
  ...over,
});

describe("leaveOverlaps (mirrors the database rule)", () => {
  const a = { startsOn: "2026-12-20", endsOn: "2026-12-22", startTime: null, endTime: null };
  it("whole days that share a date overlap", () => {
    expect(leaveOverlaps(a, { ...a, startsOn: "2026-12-22", endsOn: "2026-12-23" })).toBe(true);
    expect(leaveOverlaps(a, { ...a, startsOn: "2026-12-23", endsOn: "2026-12-23" })).toBe(false);
  });
  it("part days on the same date overlap only when their times do", () => {
    const am = {
      startsOn: "2026-12-20",
      endsOn: "2026-12-20",
      startTime: "09:00",
      endTime: "13:00",
    };
    expect(leaveOverlaps(am, { ...am, startTime: "12:00", endTime: "15:00" })).toBe(true);
    expect(leaveOverlaps(am, { ...am, startTime: "13:00", endTime: "17:00" })).toBe(false);
    expect(leaveOverlaps(am, a)).toBe(true);
  });
});

describe("canWithdraw", () => {
  it("allows the person's open requests", () => {
    expect(canWithdraw(req({ status: "pending" }), today)).toBe(true);
    expect(canWithdraw(req({ status: "clarification_requested" }), today)).toBe(true);
  });
  it("allows cancelling approved leave that has not started, not leave a manager recorded", () => {
    expect(canWithdraw(req({ status: "approved" }), today)).toBe(true);
    expect(canWithdraw(req({ status: "approved", startsOn: today }), today)).toBe(false);
    expect(canWithdraw(req({ status: "approved", recordedBy: "m" }), today)).toBe(false);
    expect(canWithdraw(req({ status: "pending", recordedBy: "m" }), today)).toBe(false);
  });
  it("lets the person end approved unavailability at any time", () => {
    expect(
      canWithdraw(
        req({ kind: "unavailability", status: "approved", startsOn: "2026-01-01" }),
        today,
      ),
    ).toBe(true);
  });
  it("never decided-and-closed ones", () => {
    for (const status of ["declined", "withdrawn", "cancelled"] as const)
      expect(canWithdraw(req({ status }), today)).toBe(false);
  });
});

describe("groupMyRequests", () => {
  it("sorts requests into the My requests sections, past ones into history", () => {
    const g = groupMyRequests(
      [
        req({ id: "q", status: "clarification_requested" }),
        req({ id: "p", status: "pending" }),
        req({ id: "a", status: "approved" }),
        req({ id: "d", status: "declined" }),
        req({ id: "w", status: "withdrawn" }),
        req({ id: "c", status: "cancelled" }),
        req({ id: "old", status: "approved", startsOn: "2026-11-01", endsOn: "2026-11-02" }),
        req({
          id: "weekly",
          kind: "unavailability",
          status: "approved",
          weekday: 2,
          startsOn: null,
          endsOn: null,
        }),
      ],
      today,
    );
    expect(g.answer.map((r) => r.id)).toEqual(["q"]);
    expect(g.waiting.map((r) => r.id)).toEqual(["p"]);
    expect(g.approved.map((r) => r.id)).toEqual(["a", "weekly"]);
    expect(g.declined.map((r) => r.id)).toEqual(["d"]);
    expect(g.withdrawn.map((r) => r.id)).toEqual(["w", "c"]);
    expect(g.history.map((r) => r.id)).toEqual(["old"]);
  });
  it("keeps an open request in its section even when its dates have passed", () => {
    const g = groupMyRequests(
      [req({ id: "late", startsOn: "2026-12-01", endsOn: "2026-12-01" })],
      today,
    );
    expect(g.waiting.map((r) => r.id)).toEqual(["late"]);
  });
});

describe("requestWindow", () => {
  it("is the request's dates for leave and one-off unavailability", () => {
    expect(requestWindow(req({}), today)).toEqual({ from: "2026-12-20", to: "2026-12-21" });
  });
  it("is the next four weeks of a weekly rule (within its own dates)", () => {
    expect(
      requestWindow(
        req({ kind: "unavailability", weekday: 1, startsOn: null, endsOn: null }),
        today,
      ),
    ).toEqual({
      from: today,
      to: "2027-01-06",
    });
    expect(
      requestWindow(
        req({ kind: "unavailability", weekday: 1, startsOn: "2027-01-01", endsOn: "2027-01-10" }),
        today,
      ),
    ).toEqual({ from: "2027-01-01", to: "2027-01-10" });
  });
});

describe("shiftsDuring", () => {
  const shifts = [
    {
      id: "s1",
      membershipId: "m",
      startsAt: "2026-12-20T09:00:00Z",
      endsAt: "2026-12-20T17:00:00Z",
    },
    {
      id: "s2",
      membershipId: "m",
      startsAt: "2026-12-21T18:00:00Z",
      endsAt: "2026-12-21T23:00:00Z",
    },
    {
      id: "s3",
      membershipId: "m",
      startsAt: "2026-12-22T09:00:00Z",
      endsAt: "2026-12-22T17:00:00Z",
    },
    {
      id: "x",
      membershipId: "other",
      startsAt: "2026-12-20T09:00:00Z",
      endsAt: "2026-12-20T17:00:00Z",
    },
  ];
  it("finds the person's shifts on the requested dates", () => {
    expect(shiftsDuring(shifts, "m", req({}), today).map((s) => s.id)).toEqual(["s1", "s2"]);
  });
  it("only shifts that meet the requested times on a part day", () => {
    const evening = req({
      startsOn: "2026-12-21",
      endsOn: "2026-12-21",
      startTime: "09:00",
      endTime: "12:00",
    });
    expect(shiftsDuring(shifts, "m", evening, today)).toEqual([]);
  });
  it("only the rule's weekday for weekly unavailability", () => {
    // 22/12/2026 is a Tuesday (2).
    const weekly = req({
      kind: "unavailability",
      weekday: 2,
      startsOn: "2026-12-14",
      endsOn: "2026-12-31",
    });
    expect(shiftsDuring(shifts, "m", weekly, today).map((s) => s.id)).toEqual(["s3"]);
  });
});

describe("teamOverlap", () => {
  it("lists colleagues in the same departments off on overlapping dates", () => {
    const others = [
      {
        id: "1",
        membershipId: "a",
        startsOn: "2026-12-21",
        endsOn: "2026-12-24",
        status: "approved",
      },
      {
        id: "2",
        membershipId: "b",
        startsOn: "2026-12-25",
        endsOn: "2026-12-26",
        status: "approved",
      },
      {
        id: "3",
        membershipId: "c",
        startsOn: "2026-12-20",
        endsOn: "2026-12-20",
        status: "pending",
      },
      {
        id: "4",
        membershipId: "me",
        startsOn: "2026-12-20",
        endsOn: "2026-12-20",
        status: "approved",
      },
      {
        id: "5",
        membershipId: "d",
        startsOn: "2026-12-20",
        endsOn: "2026-12-20",
        status: "declined",
      },
    ];
    const sameDept = new Set(["a", "b", "d", "me"]);
    expect(
      teamOverlap(
        { id: "r", membershipId: "me", from: "2026-12-20", to: "2026-12-21" },
        others,
        sameDept,
      ).map((o) => o.id),
    ).toEqual(["1"]);
  });
});

describe("busyDays", () => {
  it("lists busy events, no-leave dates and bank holidays inside the window at the person's sites", () => {
    const out = busyDays(
      { from: "2026-12-20", to: "2026-12-26" },
      [
        {
          name: "Christmas party",
          kind: "event",
          startsOn: "2026-12-19",
          endsOn: "2026-12-20",
          locationId: "L1",
        },
        {
          name: "Elsewhere",
          kind: "event",
          startsOn: "2026-12-20",
          endsOn: "2026-12-20",
          locationId: "L2",
        },
        {
          name: "Peak",
          kind: "blackout",
          startsOn: "2026-12-24",
          endsOn: "2026-12-31",
          locationId: "L1",
        },
        {
          name: "Later",
          kind: "event",
          startsOn: "2027-01-02",
          endsOn: "2027-01-02",
          locationId: "L1",
        },
      ],
      [{ on: "2026-12-25", name: "Christmas Day" }],
      ["L1"],
    );
    expect(out.map((d) => d.name)).toEqual(["Christmas party", "Peak", "Christmas Day"]);
    expect(out.map((d) => d.kind)).toEqual(["event", "blackout", "bank_holiday"]);
  });
});

describe("record warnings (leave a manager records)", () => {
  it("reads the database's warnings and asks for a confirm only for unavailability or cover", () => {
    const w = parseRecordWarnings({
      leave: false,
      unavailability: [
        {
          weekday: null,
          starts_on: "2027-05-01",
          ends_on: "2027-05-01",
          start_time: "18:00",
          end_time: "23:00",
          status: "approved",
          note: "College",
        },
      ],
      team_off: 2,
    });
    expect(w).toEqual({
      leave: false,
      teamOff: 2,
      unavailability: [
        {
          weekday: null,
          startsOn: "2027-05-01",
          endsOn: "2027-05-01",
          startTime: "18:00",
          endTime: "23:00",
          status: "approved",
          note: "College",
        },
      ],
    });
    expect(needsConfirm(w)).toBe(true);
    expect(needsConfirm({ ...w, unavailability: [] })).toBe(true);
    expect(needsConfirm({ ...w, unavailability: [], teamOff: 0 })).toBe(false);
  });

  it("treats a missing or malformed answer as no warnings, never as a block", () => {
    expect(parseRecordWarnings(null)).toEqual({ leave: false, unavailability: [], teamOff: 0 });
    expect(parseRecordWarnings({ leave: "yes", unavailability: "x", team_off: "3" })).toEqual({
      leave: false,
      unavailability: [],
      teamOff: 0,
    });
  });
});

describe("oldestOpen", () => {
  const at = (id: string, status: MyRequest["status"], createdAt: string) => ({
    ...req({ id, status }),
    createdAt,
  });
  it("lists open requests (waiting or needing an answer) oldest first", () => {
    const g = groupMyRequests(
      [
        at("new", "pending", "2026-12-09T10:00:00Z"),
        at("q", "clarification_requested", "2026-12-05T10:00:00Z"),
        at("old", "pending", "2026-12-01T10:00:00Z"),
        at("ok", "approved", "2026-11-01T10:00:00Z"),
      ],
      today,
    );
    expect(oldestOpen(g).map((r) => r.id)).toEqual(["old", "q", "new"]);
  });
  it("is empty when nothing is open", () => {
    expect(
      oldestOpen(groupMyRequests([at("ok", "approved", "2026-12-01T10:00:00Z")], today)),
    ).toEqual([]);
  });
});
