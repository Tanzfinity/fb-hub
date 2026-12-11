import { describe, expect, it } from "vitest";
import { changedAnchors, removedAnchors } from "./diff";

describe("changedAnchors", () => {
  it("marks sections changed or added since the previous version, in that order", () => {
    expect(
      changedAnchors({ note: "Updated", added: ["s3"], removed: ["gone"], changed: ["s2"] }),
    ).toEqual(["s2", "s3"]);
  });

  it("gives nothing for a first version or an unreadable comparison", () => {
    expect(changedAnchors(null)).toEqual([]);
    expect(changedAnchors("x")).toEqual([]);
    expect(changedAnchors({ added: "s1", changed: [1, "s2"] })).toEqual(["s2"]);
  });
});

describe("removedAnchors", () => {
  it("lists removed anchors once and ignores anything else", () => {
    expect(removedAnchors({ removed: ["a", "b", "a", 3] })).toEqual(["a", "b"]);
    expect(removedAnchors(null)).toEqual([]);
    expect(removedAnchors({ changed: ["x"] })).toEqual([]);
  });
});
