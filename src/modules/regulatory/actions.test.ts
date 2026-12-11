import { describe, expect, it } from "vitest";
import { assessSchema, controlLinkSchema, obligationSchema, prefsSchema } from "./schemas";

const item = "0b6f1c1e-6d0e-4c3c-9b8a-7a1d2c3e4f50";

describe("assessSchema", () => {
  it("accepts a decision the business makes", () => {
    for (const status of ["not_applicable", "action_required", "implemented"]) {
      expect(assessSchema.safeParse({ itemId: item, status }).success).toBe(true);
    }
  });
  it("refuses impact_assessment_required: it is worked out, never chosen", () => {
    expect(
      assessSchema.safeParse({ itemId: item, status: "impact_assessment_required" }).success,
    ).toBe(false);
  });
  it("turns an empty property into the whole business", () => {
    const r = assessSchema.parse({ itemId: item, status: "implemented", locationId: "" });
    expect(r.locationId).toBeNull();
  });
});

describe("obligationSchema", () => {
  const ok = { itemId: item, requirement: "Keep allergen records", reviewFrequency: "annual" };
  it("accepts a plain obligation", () => {
    expect(obligationSchema.safeParse(ok).success).toBe(true);
  });
  it("refuses a requirement over 2,000 characters", () => {
    expect(obligationSchema.safeParse({ ...ok, requirement: "x".repeat(2001) }).success).toBe(
      false,
    );
  });
  it("refuses a review frequency outside the database's list", () => {
    for (const f of ["yearly", "weekly", ""]) {
      expect(obligationSchema.safeParse({ ...ok, reviewFrequency: f }).success).toBe(false);
    }
    for (const f of ["none", "monthly", "quarterly", "six_monthly", "annual"]) {
      expect(obligationSchema.safeParse({ ...ok, reviewFrequency: f }).success).toBe(true);
    }
  });
});

describe("controlLinkSchema", () => {
  it("accepts a known kind and refuses others", () => {
    const base = { obligationId: item, refId: item, on: true };
    expect(controlLinkSchema.safeParse({ ...base, kind: "sop" }).success).toBe(true);
    expect(controlLinkSchema.safeParse({ ...base, kind: "rota" }).success).toBe(false);
  });
});

describe("prefsSchema", () => {
  it("keeps only known areas", () => {
    expect(prefsSchema.safeParse({ categories: ["food_safety"], digest: true }).success).toBe(true);
    expect(prefsSchema.safeParse({ categories: ["nonsense"], digest: true }).success).toBe(false);
  });
});
