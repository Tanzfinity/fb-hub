import { describe, expect, it } from "vitest";
import { initialsOf } from "./initials";

describe("initialsOf", () => {
  it("takes the first letters of the first two words", () => {
    expect(initialsOf("Oakmere House")).toBe("OH");
    expect(initialsOf("priya shah lewis")).toBe("PS");
    expect(initialsOf("The Brasserie & Bar")).toBe("TB");
  });

  it("skips words that do not start with a letter or number", () => {
    expect(initialsOf("Oakmere & Co")).toBe("OC");
  });

  it("falls back to a question mark", () => {
    expect(initialsOf("")).toBe("?");
    expect(initialsOf("  ")).toBe("?");
  });
});
