import { describe, expect, it } from "vitest";
import { healthStatus, overallHealth, toHealthAreas, type HealthArea } from "./health";

const area = (key: HealthArea["key"], score: number | null, prevScore: number | null = null) =>
  ({ key, due: 10, done: 0, score, prevScore }) as HealthArea;

describe("overallHealth", () => {
  it("is the plain average of the areas that have a score, rounded", () => {
    const o = overallHealth([
      area("foodSafety", 90),
      area("cleaning", 81),
      area("staffing", null),
      area("maintenance", 70),
    ]);
    expect(o.score).toBe(80); // (90 + 81 + 70) / 3 = 80.33
  });

  it("rounds halves up", () => {
    expect(overallHealth([area("foodSafety", 90), area("cleaning", 81)]).score).toBe(86); // 85.5
  });

  it("is null when no area has a score, and when there are no areas", () => {
    expect(overallHealth([area("foodSafety", null), area("cleaning", null)]).score).toBeNull();
    expect(overallHealth([]).score).toBeNull();
  });

  it("compares with last week only when both weeks have a score", () => {
    const o = overallHealth([area("foodSafety", 90, 80), area("cleaning", 70, 76)]);
    expect(o.score).toBe(80);
    expect(o.previous).toBe(78);
    expect(o.change).toBe(2);
    const noLastWeek = overallHealth([area("foodSafety", 90, null)]);
    expect(noLastWeek.previous).toBeNull();
    expect(noLastWeek.change).toBeNull();
    const noThisWeek = overallHealth([area("foodSafety", null, 80)]);
    expect(noThisWeek.score).toBeNull();
    expect(noThisWeek.change).toBeNull();
  });
});

describe("healthStatus", () => {
  it("uses the bands 90 and 75", () => {
    expect(healthStatus(100)).toBe("onTrack");
    expect(healthStatus(90)).toBe("onTrack");
    expect(healthStatus(89)).toBe("attention");
    expect(healthStatus(75)).toBe("attention");
    expect(healthStatus(74)).toBe("atRisk");
    expect(healthStatus(0)).toBe("atRisk");
  });
});

describe("toHealthAreas", () => {
  it("maps the database rows in board order and keeps nulls as null", () => {
    const rows = [
      {
        area: "maintenance",
        due: 5,
        done: 3,
        score: 60,
        prev_due: 6,
        prev_done: 6,
        prev_score: 100,
      },
      {
        area: "food_safety",
        due: 3,
        done: 1,
        score: null,
        prev_due: 0,
        prev_done: 0,
        prev_score: null,
      },
      { area: "unknown", due: 9, done: 9, score: 100, prev_due: 0, prev_done: 0, prev_score: null },
    ];
    expect(toHealthAreas(rows)).toEqual([
      { key: "foodSafety", due: 3, done: 1, score: null, prevScore: null },
      { key: "maintenance", due: 5, done: 3, score: 60, prevScore: 100 },
    ]);
  });
});
