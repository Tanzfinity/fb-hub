import { describe, expect, it } from "vitest";
import { noticeSchema, siteSchema } from "./martyns-law-schemas";

const loc = "6f0d3b1c-2a4e-4c3b-9a51-0d3e7b1f2c44";

describe("siteSchema", () => {
  it("accepts a whole capacity and a 3, 6 or 12 month interval", () => {
    const r = siteSchema.safeParse({
      locationId: loc,
      capacity: "350",
      note: " Licence ",
      drillMonths: "6",
    });
    expect(r.success && r.data).toEqual({
      locationId: loc,
      capacity: 350,
      note: "Licence",
      drillMonths: 6,
    });
  });
  it.each([["abc"], ["0"], ["100001"], ["12.5"]])("refuses capacity %s", (capacity) => {
    expect(
      siteSchema.safeParse({ locationId: loc, capacity, note: "", drillMonths: "6" }).success,
    ).toBe(false);
  });
  it("refuses other drill intervals and long notes", () => {
    expect(
      siteSchema.safeParse({ locationId: loc, capacity: "300", note: "", drillMonths: "5" })
        .success,
    ).toBe(false);
    expect(
      siteSchema.safeParse({
        locationId: loc,
        capacity: "300",
        note: "x".repeat(201),
        drillMonths: "6",
      }).success,
    ).toBe(false);
  });
});

describe("noticeSchema", () => {
  const today = "2026-12-18";
  it("accepts a past date and a known reason", () => {
    expect(
      noticeSchema(today).safeParse({
        locationId: loc,
        notifiedOn: "2026-12-01",
        reason: "became_responsible",
        note: "",
      }).success,
    ).toBe(true);
  });
  it("refuses future dates, unknown reasons and long notes", () => {
    const s = noticeSchema(today);
    expect(
      s.safeParse({ locationId: loc, notifiedOn: "2026-12-19", reason: "became_responsible" })
        .success,
    ).toBe(false);
    expect(
      s.safeParse({ locationId: loc, notifiedOn: "2026-12-01", reason: "other" }).success,
    ).toBe(false);
    expect(
      s.safeParse({
        locationId: loc,
        notifiedOn: "2026-12-01",
        reason: "details_changed",
        note: "x".repeat(301),
      }).success,
    ).toBe(false);
  });
});
