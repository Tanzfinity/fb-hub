import { describe, expect, it } from "vitest";
import {
  LOST_STATUSES,
  faultSchema,
  isPastKeeping,
  keepDaysSchema,
  lostStatusSchema,
  lostItemSchema,
  parseLostFilters,
  lostStatusTone,
} from "./lost";

describe("lostStatusTone", () => {
  it.each([
    ["held", "info"],
    ["claimed", "warning"],
    ["returned", "success"],
    ["handed_to_police", "neutral"],
    ["disposed", "neutral"],
  ] as const)("%s is %s", (status, tone) => {
    expect(lostStatusTone(status)).toBe(tone);
  });

  it("covers every status", () => {
    for (const s of LOST_STATUSES) expect(lostStatusTone(s)).toBeTruthy();
  });
});

describe("isPastKeeping", () => {
  it("is not past on the keeping date itself", () => {
    expect(isPastKeeping("2026-12-15", "2026-12-15")).toBe(false);
  });
  it("is past the day after", () => {
    expect(isPastKeeping("2026-12-14", "2026-12-15")).toBe(true);
  });
});

describe("faultSchema", () => {
  const base = {
    roomId: "8b0c5a3e-5f0e-4b9b-9a37-3d8f3c2f1a10",
    clientId: "1c7f2d2a-77f4-4a9c-8b1e-0f6b0c3d2e11",
    title: "Shower leaking",
    details: "",
    priority: "normal",
    outOfOrder: "1",
  };
  it("accepts a fault", () => {
    const r = faultSchema.safeParse(base);
    expect(r.success && r.data.details).toBe(null);
    expect(r.success && r.data.outOfOrder).toBe(true);
  });
  it("needs 3 to 80 characters", () => {
    expect(faultSchema.safeParse({ ...base, title: "ab" }).success).toBe(false);
    expect(faultSchema.safeParse({ ...base, title: "x".repeat(81) }).success).toBe(false);
    expect(faultSchema.safeParse({ ...base, title: "x".repeat(80) }).success).toBe(true);
  });
  it("leaves the room in service when the box is not ticked", () => {
    const r = faultSchema.safeParse({ ...base, outOfOrder: null });
    expect(r.success && r.data.outOfOrder).toBe(false);
  });
});

describe("lostStatusSchema", () => {
  const base = { itemId: "8b0c5a3e-5f0e-4b9b-9a37-3d8f3c2f1a10", note: "" };
  it("needs a reason to dispose of an item", () => {
    expect(lostStatusSchema.safeParse({ ...base, status: "disposed" }).success).toBe(false);
    expect(
      lostStatusSchema.safeParse({ ...base, status: "disposed", note: "Kept past the date" })
        .success,
    ).toBe(true);
  });
  it("does not need a note for the other outcomes", () => {
    expect(lostStatusSchema.safeParse({ ...base, status: "returned" }).success).toBe(true);
  });
});

describe("keepDaysSchema", () => {
  it("is 1 to 3,650 days", () => {
    expect(keepDaysSchema.safeParse("0").success).toBe(false);
    expect(keepDaysSchema.safeParse("1").success).toBe(true);
    expect(keepDaysSchema.safeParse("3650").success).toBe(true);
    expect(keepDaysSchema.safeParse("3651").success).toBe(false);
    expect(keepDaysSchema.safeParse("ninety").success).toBe(false);
  });
});

describe("lostItemSchema", () => {
  const base = {
    locationId: "8b0c5a3e-5f0e-4b9b-9a37-3d8f3c2f1a10",
    roomId: "",
    description: "Black umbrella",
    category: "other",
    storage: "",
    foundAt: "2026-07-01T10:30",
    clientId: "1c7f2d2a-77f4-4a9c-8b1e-0f6b0c3d2e11",
  };
  it("turns the London time into UTC and blanks into nulls", () => {
    const r = lostItemSchema.safeParse(base);
    expect(r.success && r.data.foundAt).toBe("2026-07-01T09:30:00.000Z");
    expect(r.success && r.data.roomId).toBe(null);
    expect(r.success && r.data.storage).toBe(null);
  });
  it("needs 3 to 300 characters and a known category", () => {
    expect(lostItemSchema.safeParse({ ...base, description: "ab" }).success).toBe(false);
    expect(lostItemSchema.safeParse({ ...base, category: "shoes" }).success).toBe(false);
  });
  it("leaves the time to the database when it is blank", () => {
    const r = lostItemSchema.safeParse({ ...base, foundAt: "" });
    expect(r.success && r.data.foundAt).toBe(null);
  });
  it("refuses a time it cannot read", () => {
    expect(lostItemSchema.safeParse({ ...base, foundAt: "yesterday" }).success).toBe(false);
  });
});

describe("parseLostFilters", () => {
  it("shows items still held by default", () => {
    expect(parseLostFilters({})).toEqual({
      status: "held",
      roomId: null,
      from: null,
      to: null,
      q: "",
    });
  });
  it("keeps valid choices and drops the rest", () => {
    expect(
      parseLostFilters({
        status: "all",
        room: "8b0c5a3e-5f0e-4b9b-9a37-3d8f3c2f1a10",
        from: "2026-12-01",
        to: "nonsense",
        q: "  umbrella ",
      }),
    ).toEqual({
      status: "all",
      roomId: "8b0c5a3e-5f0e-4b9b-9a37-3d8f3c2f1a10",
      from: "2026-12-01",
      to: null,
      q: "umbrella",
    });
    expect(parseLostFilters({ status: "lost", room: "101" }).status).toBe("held");
    expect(parseLostFilters({ room: "101" }).roomId).toBe(null);
  });
  it("takes the first value when a field is repeated", () => {
    expect(parseLostFilters({ status: ["returned", "held"] }).status).toBe("returned");
  });
  it("caps the search at 100 characters", () => {
    expect(parseLostFilters({ q: "x".repeat(150) }).q).toHaveLength(100);
  });
});
