import { describe, expect, it } from "vitest";
import { changedAnchors } from "./diff";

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
