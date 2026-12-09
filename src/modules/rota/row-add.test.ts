import { describe, expect, it } from "vitest";
import { insertChange, snapStart } from "./row-add";

describe("snapStart", () => {
  it("rounds down to the half hour", () => {
    expect(snapStart(0.5, 6, 24)).toBe("15:00");
    expect(snapStart(0.53, 6, 24)).toBe("15:30");
  });
  it("keeps a 4 h shift inside the track", () => {
    expect(snapStart(0.99, 6, 24)).toBe("20:00");
  });
  it("never starts before the track", () => {
    expect(snapStart(-0.2, 6, 24)).toBe("06:00");
  });
});

describe("insertChange", () => {
  const base = {
    ref: "new-row-1",
    locationId: "loc",
    membershipId: "m1",
    day: "2026-12-15",
    breakMinutes: 0,
    departmentId: "d1",
  };
  it("turns London times into an insert (GMT in December)", () => {
    const op = insertChange({ ...base, start: "18:00", end: "22:00" });
    expect(op).toMatchObject({
      op: "insert",
      ref: "new-row-1",
      location_id: "loc",
      membership_id: "m1",
      department_id: "d1",
      starts_at: "2026-12-15T18:00:00.000Z",
      ends_at: "2026-12-15T22:00:00.000Z",
      break_minutes: 0,
      is_training: false,
    });
  });
  it("an end before the start finishes the next day", () => {
    const op = insertChange({ ...base, start: "22:00", end: "02:00" });
    expect(op).toMatchObject({ ends_at: "2026-12-16T02:00:00.000Z" });
  });
  it("uses BST in summer", () => {
    const op = insertChange({ ...base, day: "2026-07-01", start: "18:00", end: "22:00" });
    expect(op).toMatchObject({ starts_at: "2026-07-01T17:00:00.000Z" });
  });
});
