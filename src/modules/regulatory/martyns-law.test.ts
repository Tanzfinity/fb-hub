import { describe, expect, it } from "vitest";
import { awareness, drillDue, PROCEDURES, tierFor } from "./martyns-law";
import messages from "@/messages/en-GB.json";
import { PACK_TEMPLATES } from "./martyns-law-templates";

describe("tierFor", () => {
  it("follows the GOV.UK factsheet thresholds", () => {
    expect(tierFor(null)).toBe("unknown");
    expect(tierFor(199)).toBe("below");
    expect(tierFor(200)).toBe("standard");
    expect(tierFor(799)).toBe("standard");
    expect(tierFor(800)).toBe("enhanced");
  });
});

describe("drillDue", () => {
  it("counts from the pack when there has been no drill", () => {
    expect(drillDue(null, "2026-06-01", 6, "2026-12-18")).toEqual({
      dueOn: "2026-12-01",
      overdue: true,
    });
  });
  it("counts from the last drill", () => {
    expect(drillDue("2026-11-02", "2026-06-01", 6, "2026-12-18")).toEqual({
      dueOn: "2027-05-02",
      overdue: false,
    });
  });
  it("is due on the day itself", () => {
    expect(drillDue("2026-09-18", "2026-06-01", 3, "2026-12-18")).toEqual({
      dueOn: "2026-12-18",
      overdue: true,
    });
  });
  it("keeps month ends in range", () => {
    expect(drillDue("2026-08-31", null, 6, "2026-12-18").dueOn).toBe("2027-02-28");
  });
  it("has no date without a pack", () => {
    expect(drillDue(null, null, 6, "2026-12-18")).toEqual({ dueOn: null, overdue: false });
  });
});

describe("awareness", () => {
  it("is never complete for a site with nobody assigned", () => {
    expect(awareness(0, 0)).toEqual({ aware: 0, staff: 0, all: false });
    expect(awareness(18, 18).all).toBe(true);
    expect(awareness(12, 18).all).toBe(false);
  });
});

describe("PACK_TEMPLATES", () => {
  it("has the four procedures in the stored order", () => {
    expect(PROCEDURES).toEqual(["evacuation", "invacuation", "lockdown", "communication"]);
    expect(Object.keys(PACK_TEMPLATES)).toEqual([...PROCEDURES]);
  });
  it("never claims compliance or safety", () => {
    for (const t of Object.values(PACK_TEMPLATES)) {
      const text = [t.sopTitle, t.sopBody, t.drillName, ...t.drillItems.map((i) => i.label)].join(
        " ",
      );
      expect(text).not.toMatch(/complian|complies|meets the law|\bsafe\b/i);
      expect(t.sopBody).toContain("Adapt this to your venue");
    }
  });
  it("records a number of people in every drill, never names", () => {
    for (const t of Object.values(PACK_TEMPLATES)) {
      expect(t.drillItems).toContainEqual({
        kind: "number",
        label: "Number of people taking part",
        required: true,
      });
      expect(t.drillItems.some((i) => /name/i.test(i.label))).toBe(false);
      expect(t.sopTitle.length).toBeLessThanOrEqual(160);
      expect(t.drillName.length).toBeLessThanOrEqual(120);
    }
  });
});

describe("Martyn's Law page wording", () => {
  const strings = (v: unknown): string[] =>
    typeof v === "string" ? [v] : Object.values(v as object).flatMap(strings);
  const all = strings(messages.regulatory.martynsLaw);

  it("never claims a site meets the law or is safe", () => {
    for (const s of all) expect(s).not.toMatch(/\b(compliant|complies|safe)\b|meets the law/i);
  });

  it("always carries the not-in-force and not-legal-advice lines", () => {
    expect(messages.regulatory.martynsLaw.notInForce).toBe(
      "Not yet in force. Expected spring 2027 at the earliest; the date is not confirmed.",
    );
    expect(messages.regulatory.martynsLaw.guide).toContain("A guide, not legal advice.");
  });
});
