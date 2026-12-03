import { describe, expect, it } from "vitest";
import { matchesDept, memberInDept, parseDeptFilter } from "./dept-filter";

const depts = [{ id: "bar" }, { id: "kitchen" }, { id: "rooms" }];

describe("parseDeptFilter", () => {
  it("defaults to all", () => {
    expect(parseDeptFilter(undefined, depts)).toMatchObject({ all: true, param: "all" });
    expect(parseDeptFilter("", depts).all).toBe(true);
    expect(parseDeptFilter("all", depts).all).toBe(true);
  });

  it("reads a comma list and repeated params, dropping unknown ids", () => {
    const f = parseDeptFilter("bar,kitchen,nope", depts);
    expect(f).toEqual({ all: false, ids: ["bar", "kitchen"], none: false, param: "bar,kitchen" });
    expect(parseDeptFilter(["bar", "kitchen", "bar"], depts).ids).toEqual(["bar", "kitchen"]);
  });

  it("supports 'none' alone or with departments", () => {
    expect(parseDeptFilter("none", depts)).toEqual({
      all: false,
      ids: [],
      none: true,
      param: "none",
    });
    expect(parseDeptFilter(["rooms", "none"], depts).param).toBe("rooms,none");
  });

  it("falls back to all when nothing valid is chosen, or 'all' is among them", () => {
    expect(parseDeptFilter("nope", depts).all).toBe(true);
    expect(parseDeptFilter(["bar", "all"], depts).all).toBe(true);
  });
});

describe("matching", () => {
  const f = parseDeptFilter("bar,none", depts);
  it("matches shifts by department", () => {
    expect(matchesDept(f, "bar")).toBe(true);
    expect(matchesDept(f, "kitchen")).toBe(false);
    expect(matchesDept(f, null)).toBe(true);
    expect(matchesDept(parseDeptFilter("bar", depts), null)).toBe(false);
  });
  it("matches people by any of their departments", () => {
    expect(memberInDept(f, ["kitchen", "bar"])).toBe(true);
    expect(memberInDept(f, ["kitchen"])).toBe(false);
    expect(memberInDept(parseDeptFilter(undefined, depts), undefined)).toBe(true);
  });
});
