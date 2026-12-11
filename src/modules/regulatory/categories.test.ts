import { describe, expect, it } from "vitest";
import { REG_CATEGORIES, categoryAreas, isRegCategory } from "./categories";

describe("categories", () => {
  it("lists the 11 areas in the agreed order", () => {
    expect(REG_CATEGORIES).toEqual([
      "food_safety",
      "health_safety",
      "fire_safety",
      "employment",
      "licensing",
      "environment",
      "data_protection",
      "accessibility",
      "consumer",
      "industry_guidance",
      "other",
    ]);
  });
  it("gives every category at least one app area", () => {
    for (const c of REG_CATEGORIES) expect(categoryAreas[c].length).toBeGreaterThan(0);
    expect(categoryAreas.food_safety).toEqual(["fnb", "safety"]);
  });
  it("recognises category keys from a URL", () => {
    expect(isRegCategory("licensing")).toBe(true);
    expect(isRegCategory("constructor")).toBe(false);
  });
});
