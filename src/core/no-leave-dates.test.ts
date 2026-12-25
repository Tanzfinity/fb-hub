import { describe, expect, it } from "vitest";
import { noLeaveDates } from "./no-leave-dates";

const row = (location_id: string | null, name = "Christmas", from = "2026-12-24") => ({
  location_id,
  name,
  starts_on: from,
  ends_on: "2026-12-26",
});
const both = [
  { id: "house", name: "Oakmere House" },
  { id: "brasserie", name: "Oakmere Brasserie" },
];

describe("dates with no leave", () => {
  it("shows the same dates at two properties once, and names neither when it is all of them", () => {
    const lines = noLeaveDates([row("house"), row("brasserie")], both);
    expect(lines).toHaveLength(1);
    expect(lines[0].at).toEqual([]);
  });

  it("names the property when the dates are not for every one", () => {
    expect(noLeaveDates([row("house")], both)[0].at).toEqual(["Oakmere House"]);
    expect(noLeaveDates([row(null)], both)[0].at).toEqual([]);
  });

  it("keeps different names or dates apart, in the order given", () => {
    const lines = noLeaveDates(
      [row("house"), row("house", "Stocktake"), row("house", "Christmas", "2026-12-20")],
      both,
    );
    expect(lines.map((l) => [l.name, l.from])).toEqual([
      ["Christmas", "2026-12-24"],
      ["Stocktake", "2026-12-24"],
      ["Christmas", "2026-12-20"],
    ]);
  });
});
