import { describe, expect, it } from "vitest";
import { byName, matchesSearch, searchWords } from "./people-search";

describe("people search", () => {
  it("finds every word in any order, whatever the capitals or accents", () => {
    const texts = ["Zoë O'Brien", "Head chef", null, "Kitchen"];
    expect(matchesSearch("zoe", texts)).toBe(true);
    expect(matchesSearch("chef O'BRIEN", texts)).toBe(true);
    expect(matchesSearch("zoe bar", texts)).toBe(false);
  });

  it("nothing typed shows everyone", () => {
    expect(matchesSearch(searchWords(undefined), ["Ana"])).toBe(true);
    expect(matchesSearch(searchWords("   "), ["Ana"])).toBe(true);
    expect(searchWords(["a", "b"])).toBe("");
    expect(searchWords("  ana   maria ")).toBe("ana maria");
  });

  it("sorts by name", () => {
    const names = ["tom", "Élise", "Zoë", "Ella", "Eve"].map((name) => ({ name }));
    expect(names.sort(byName).map((n) => n.name)).toEqual(["Élise", "Ella", "Eve", "tom", "Zoë"]);
  });
});
