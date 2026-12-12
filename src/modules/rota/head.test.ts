import { describe, expect, it } from "vitest";
import { groupLine, pillParam, rotaHeadLine, shiftName, weekState } from "./head";

describe("rotaHeadLine", () => {
  it("joins week, site and status with middle dots", () => {
    expect(rotaHeadLine({ week: "Week of 14/12/2026", site: "Oakmere", status: "Draft" })).toBe(
      "Week of 14/12/2026 · Oakmere · Draft",
    );
  });
  it("leaves out a missing status", () => {
    expect(rotaHeadLine({ week: "Week of 14/12/2026", site: "Oakmere", status: null })).toBe(
      "Week of 14/12/2026 · Oakmere",
    );
  });
});

describe("pillParam", () => {
  const all = { all: true, ids: [], none: false };
  it("from all departments, a pill shows only that department", () => {
    expect(pillParam(all, "a")).toBe("a");
  });
  it("adds a second department to the selection", () => {
    expect(pillParam({ all: false, ids: ["a"], none: false }, "b")).toBe("a,b");
  });
  it("removes a selected department", () => {
    expect(pillParam({ all: false, ids: ["a", "b"], none: false }, "a")).toBe("b");
  });
  it("back to all when the last one is removed", () => {
    expect(pillParam({ all: false, ids: ["a"], none: false }, "a")).toBe("all");
  });
  it("keeps and toggles the no-department choice", () => {
    expect(pillParam({ all: false, ids: ["a"], none: true }, "b")).toBe("a,b,none");
    expect(pillParam({ all: false, ids: ["a"], none: true }, "none")).toBe("a");
    expect(pillParam(all, "none")).toBe("none");
  });
});

describe("weekState", () => {
  it("nothing to publish and something published: published", () => {
    expect(weekState({ drafts: 0, changed: 0, removed: 0, published: 4 })).toBe("published");
  });
  it("nothing at all: empty", () => {
    expect(weekState({ drafts: 0, changed: 0, removed: 0, published: 0 })).toBe("empty");
  });
  it("only drafts: draft", () => {
    expect(weekState({ drafts: 3, changed: 0, removed: 0, published: 0 })).toBe("draft");
  });
  it("published with edits: changed", () => {
    expect(weekState({ drafts: 1, changed: 0, removed: 0, published: 2 })).toBe("changed");
    expect(weekState({ drafts: 0, changed: 0, removed: 1, published: 0 })).toBe("changed");
  });
});

describe("groupLine", () => {
  it("reads NAME · N PEOPLE · H H in the board's words", () => {
    expect(groupLine("Management", 2, 64)).toEqual({ name: "Management", people: 2, hours: 64 });
    expect(groupLine("Bar", 1, 7.25)).toEqual({ name: "Bar", people: 1, hours: 7.3 });
  });
});

describe("shiftName", () => {
  it("is the time, then job, department and states, for the box's title and screen readers", () => {
    expect(shiftName("09:00–17:00", ["Waitress", "Front of house", null, "Draft"])).toBe(
      "09:00–17:00, Waitress, Front of house, Draft",
    );
    expect(shiftName("10:00–18:00", [])).toBe("10:00–18:00");
  });
});
