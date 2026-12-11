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

describe("titlePattern", () => {
  it("escapes the LIKE wildcards and backslash, and wraps in %", async () => {
    const { titlePattern } = await import("./filters");
    expect(titlePattern("allergen")).toBe("%allergen%");
    expect(titlePattern("50%_off\\")).toBe("%50\\%\\_off\\\\%");
  });
});

describe("parsePage", () => {
  it("accepts whole pages from 1, else 1", async () => {
    const { parsePage } = await import("./filters");
    expect(parsePage("3")).toBe(3);
    for (const v of [undefined, "0", "-1", "2.5", "abc", "100000"]) expect(parsePage(v)).toBe(1);
  });
});
