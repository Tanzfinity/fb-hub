import { describe, expect, it } from "vitest";
import { shiftStatus } from "./shift-status";

const shift = {
  id: "s1",
  membership_id: "m1",
  starts_at: "2026-12-06T09:00:00.000Z",
  ends_at: "2026-12-06T17:00:00.000Z",
};
const now = "2026-12-06T12:00:00.000Z";
const base = { now, timeOn: true, onLeave: false, breakOpen: false };
const entry = { id: "e1", clock_in_at: "2026-12-06T08:55:00.000Z", clock_out_at: null };

describe("shiftStatus", () => {
  it("is 'not in' for a started shift with no clock-in when time & attendance is on", () => {
    expect(shiftStatus(shift, base)).toBe("notIn");
  });

  it("is 'working' for the same shift without time & attendance", () => {
    expect(shiftStatus(shift, { ...base, timeOn: false })).toBe("working");
  });

  it("is 'working' once clocked in, 'break' with an open break, 'done' after clocking out", () => {
    expect(shiftStatus(shift, { ...base, entry })).toBe("working");
    expect(shiftStatus(shift, { ...base, entry, breakOpen: true })).toBe("break");
    expect(
      shiftStatus(shift, {
        ...base,
        entry: { ...entry, clock_out_at: "2026-12-06T11:00:00.000Z" },
      }),
    ).toBe("done");
  });

  it("is 'later' before the start and 'done' after the end", () => {
    expect(shiftStatus(shift, { ...base, now: "2026-12-06T08:00:00.000Z" })).toBe("later");
    expect(shiftStatus(shift, { ...base, now: "2026-12-06T18:00:00.000Z" })).toBe("done");
  });

  it("lets leave win over everything", () => {
    expect(shiftStatus(shift, { ...base, onLeave: true, entry, breakOpen: true })).toBe("leave");
  });

  it("never marks an open shift (no person) as 'not in'", () => {
    expect(shiftStatus({ ...shift, membership_id: null }, base)).toBe("working");
  });
});
