import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ publicEnv: { siteUrl: "https://example.test" } }));
vi.mock("server-only", () => ({}));

const { splitAway, worksBeyond } = await import("./visitors-away");

describe("splitAway (days somebody added from another property cannot work)", () => {
  it("gives leave and days off as plain days, and times not available as availability", () => {
    const row = { weekday: null, start_time: null, end_time: null };
    expect(
      splitAway([
        {
          membership_id: "p",
          kind: "leave",
          starts_on: "2027-01-06",
          ends_on: "2027-01-08",
          ...row,
        },
        {
          membership_id: "p",
          kind: "day_off",
          starts_on: "2027-01-09",
          ends_on: "2027-01-09",
          ...row,
        },
        {
          membership_id: "p",
          kind: "unavailable",
          starts_on: null,
          ends_on: null,
          weekday: 3,
          start_time: "09:00:00",
          end_time: "12:00:00",
        },
      ]),
    ).toEqual({
      days: [
        { membership_id: "p", starts_on: "2027-01-06", ends_on: "2027-01-08" },
        { membership_id: "p", starts_on: "2027-01-09", ends_on: "2027-01-09" },
      ],
      unavailable: [
        {
          membership_id: "p",
          weekday: 3,
          start_time: "09:00:00",
          end_time: "12:00:00",
          note: null,
          starts_on: null,
          ends_on: null,
        },
      ],
    });
  });

  it("nobody away", () => {
    expect(splitAway(null)).toEqual({ days: [], unavailable: [] });
  });
});

describe("worksBeyond (hours the checks cannot count)", () => {
  const ws = (all: boolean) =>
    ({
      permissions: new Set(all ? ["locations.access_all"] : []),
      assignedLocationIds: new Set(["a", "b"]),
    }) as never;
  it("is true for work at a property the manager does not see, and only then", () => {
    expect(worksBeyond(ws(false), ["a", "c"])).toBe(true);
    expect(worksBeyond(ws(false), ["a", "b"])).toBe(false);
    expect(worksBeyond(ws(true), ["a", "c"])).toBe(false);
  });
});
