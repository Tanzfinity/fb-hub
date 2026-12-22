import { describe, expect, it } from "vitest";
import { departmentLinkState, spaAccess } from "./department-link";

describe("departmentLinkState", () => {
  it("asks for a department when none is linked", () => {
    expect(departmentLinkState(null, ["a"])).toBe("unset");
    expect(departmentLinkState(undefined, [])).toBe("unset");
  });
  it("tells an archived department from one in use", () => {
    expect(departmentLinkState("a", ["a", "b"])).toBe("linked");
    expect(departmentLinkState("gone", ["a", "b"])).toBe("archived");
  });
});

describe("spaAccess", () => {
  it("never reads a failed check as closed or open", () => {
    expect(spaAccess(null, "x")).toBe("unknown");
  });
  it("is closed for someone with no spa, whichever property is chosen", () => {
    expect(spaAccess([], "x")).toBe("closed");
    expect(spaAccess([], null)).toBe("closed");
  });
  it("keeps links to another property's booking working, and says so", () => {
    expect(spaAccess(["y"], "x")).toBe("closed_here");
    expect(spaAccess(["x", "y"], "x")).toBe("open");
    expect(spaAccess(["y"], null)).toBe("open");
  });
});
