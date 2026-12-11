import { describe, expect, it } from "vitest";
import { parseWorkspaceFilters } from "./filters";

describe("parseWorkspaceFilters", () => {
  it("drops unknown values instead of throwing", () => {
    expect(parseWorkspaceFilters({ nation: "mars", q: "allergen" })).toEqual({ q: "allergen" });
  });
  it("keeps known values and the first of repeated ones", () => {
    expect(
      parseWorkspaceFilters({ nation: ["wales", "scotland"], type: "legislation", tab: "updates" }),
    ).toEqual({ nation: "wales", type: "legislation", tab: "updates" });
  });
  it("trims and caps the search text", () => {
    expect(parseWorkspaceFilters({ q: "  " })).toEqual({});
    expect(parseWorkspaceFilters({ q: "x".repeat(300) }).q).toHaveLength(100);
  });
});
