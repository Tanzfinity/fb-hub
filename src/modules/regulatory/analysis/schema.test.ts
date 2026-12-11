import { describe, expect, it } from "vitest";
import { analysisFieldsSchema } from "./schema";

const claim = { text: "Keep records.", anchors: ["intro"], quote: "must keep records" };

describe("analysisFieldsSchema", () => {
  it("accepts the fixed form", () => {
    const r = analysisFieldsSchema.safeParse({
      points: [claim],
      duties: [claim],
      dates: [{ ...claim, date: "2027-01-06", kind: "in_force" }],
      still_to_verify: ["Who it applies to."],
    });
    expect(r.success).toBe(true);
  });
  it("refuses more than 12 duties", () => {
    const r = analysisFieldsSchema.safeParse({
      points: [],
      duties: Array.from({ length: 13 }, () => claim),
      dates: [],
      still_to_verify: [],
    });
    expect(r.success).toBe(false);
  });
  it("refuses a claim with no anchors", () => {
    const r = analysisFieldsSchema.safeParse({
      points: [{ ...claim, anchors: [] }],
      duties: [],
      dates: [],
      still_to_verify: [],
    });
    expect(r.success).toBe(false);
  });
  it("refuses an impossible date", () => {
    const r = analysisFieldsSchema.safeParse({
      points: [],
      duties: [],
      dates: [{ ...claim, date: "2027-02-30", kind: "in_force" }],
      still_to_verify: [],
    });
    expect(r.success).toBe(false);
  });
});
