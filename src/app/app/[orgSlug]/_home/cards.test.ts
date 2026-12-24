import { describe, expect, it } from "vitest";
import { applyPreference, surfaceSchema } from "@/core/workspace-prefs-core";
import { bandOf, HOME_SURFACE, homeDoc } from "./cards";

const allowed = ["today_plan", "on_shift", "jobs_by_area", "covers", "calendar"].map((key) => ({
  key,
}));
const shown = (pref: Parameters<typeof homeDoc>[1]) =>
  applyPreference(allowed, homeDoc(allowed, pref), []).map((c) => c.key);

describe("Home's saved layout", () => {
  it("has its own place, which the database already accepts", () => {
    expect(HOME_SURFACE).toBe("page:home");
    expect(surfaceSchema.safeParse(HOME_SURFACE).success).toBe(true);
  });

  it("starts with Plan, On shift and Jobs by area only", () => {
    expect(shown(null)).toEqual(["today_plan", "on_shift", "jobs_by_area"]);
  });

  it("shows a card the person added, in the place they chose", () => {
    expect(
      shown({
        order: ["covers", "today_plan", "on_shift", "jobs_by_area", "calendar"],
        hidden: ["on_shift", "calendar"],
      }),
    ).toEqual(["covers", "today_plan", "jobs_by_area"]);
  });

  it("keeps a card hidden when it became available after the layout was saved", () => {
    expect(shown({ order: ["on_shift", "today_plan", "jobs_by_area"], hidden: [] })).toEqual([
      "on_shift",
      "today_plan",
      "jobs_by_area",
    ]);
  });

  it("keeps the Sunrise band unless the person chose their picture", () => {
    expect(bandOf(undefined)).toBe("sunrise");
    expect(bandOf({ band: "anything" })).toBe("sunrise");
    expect(bandOf({ band: "picture" })).toBe("picture");
  });
});
