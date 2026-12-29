import { describe, expect, it } from "vitest";
import { helpLinesFromForm, placeValue, shares } from "./shared";

describe("shares", () => {
  it("counts only the answers that were given", () => {
    expect(shares([3, 1, 0, 1, 2])).toEqual([
      { n: 1, share: 25 },
      { n: 0, share: 0 },
      { n: 1, share: 25 },
      { n: 2, share: 50 },
    ]);
  });
  it("says 0 when everybody left it empty", () => {
    expect(shares([5, 0, 0, 0, 0]).every((s) => s.share === 0)).toBe(true);
  });
});

it("a place is one value", () => {
  expect(placeValue({ location_id: null, department_id: null })).toBe("");
  expect(placeValue({ location_id: "a", department_id: null })).toBe("a");
  expect(placeValue({ location_id: "a", department_id: "b" })).toBe("a:b");
});

it("empty help lines are left out, half-filled ones are not", () => {
  expect(helpLinesFromForm([" Care ", "", ""], ["0800 1", "", "0800 2"], ["", "", ""])).toEqual([
    { name: "Care", phone: "0800 1", web: "" },
    { name: "", phone: "0800 2", web: "" },
  ]);
});
