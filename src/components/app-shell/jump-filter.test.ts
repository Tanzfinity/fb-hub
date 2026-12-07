import { describe, expect, it } from "vitest";
import { filterPages, jumpPopup, type JumpItem } from "./jump-filter";

const items: JumpItem[] = [
  { label: "Overview", href: "/o" },
  { label: "Checklists & tasks", href: "/t", group: "Shift" },
  { label: "Food safety", href: "/fs", group: "Safety" },
  { label: "Allergens", href: "/al", group: "Safety" },
  { label: "Audits", href: "/au", group: "Safety" },
  { label: "Rota & leave", href: "/r", group: "People" },
  { label: "Timesheets", href: "/ts", group: "People" },
  { label: "Clock in", href: "/c", group: "People" },
  { label: "Team", href: "/tm", group: "People" },
  { label: "Control room", href: "/cr" },
];

const labels = (list: JumpItem[]) => list.map((i) => i.label);

describe("filterPages", () => {
  it("puts label-prefix matches first", () => {
    expect(labels(filterPages(items, "rot"))[0]).toBe("Rota & leave");
    expect(labels(filterPages(items, "ti"))).toEqual(["Timesheets"]);
  });

  it("ranks a label match before pages in a matching group", () => {
    expect(labels(filterPages(items, "safety"))).toEqual(["Food safety", "Allergens", "Audits"]);
  });

  it("ranks prefix, then contains, then group, keeping order otherwise", () => {
    expect(labels(filterPages(items, "co"))).toEqual(["Control room"]);
    expect(labels(filterPages(items, "ROTA"))).toEqual(["Rota & leave"]);
    expect(labels(filterPages(items, "e")).slice(0, 2)).toEqual(["Overview", "Checklists & tasks"]);
  });

  it("ignores case and surrounding spaces", () => {
    expect(labels(filterPages(items, "  TEAM "))).toEqual(["Team"]);
  });

  it("honours the limit", () => {
    expect(filterPages(items, "e", 3)).toHaveLength(3);
    expect(filterPages(items, "e").length).toBeLessThanOrEqual(8);
  });

  it("returns nothing for an empty query", () => {
    expect(filterPages(items, "")).toEqual([]);
    expect(filterPages(items, "   ")).toEqual([]);
  });
});

describe("jumpPopup", () => {
  it("stays closed after one character that matches no page", () => {
    expect(jumpPopup(true, "z", 0)).toEqual({ showPopup: false, expanded: false });
  });

  it("opens for one character that matches a page", () => {
    expect(jumpPopup(true, "t", 3)).toEqual({ showPopup: true, expanded: true });
  });

  it("opens from two characters even with no page (search and the no-pages hint)", () => {
    expect(jumpPopup(true, "zz", 1)).toEqual({ showPopup: true, expanded: true });
    expect(jumpPopup(true, "zz", 0)).toEqual({ showPopup: true, expanded: false });
  });

  it("stays closed while not focused or empty", () => {
    expect(jumpPopup(false, "time", 2)).toEqual({ showPopup: false, expanded: false });
    expect(jumpPopup(true, "", 0)).toEqual({ showPopup: false, expanded: false });
  });
});
