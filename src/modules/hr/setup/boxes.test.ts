import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * All boxes of HR settings share one version number. A box keyed by it starts afresh when any other
 * box is saved, and what somebody was typing in it is gone without a word.
 */
describe("HR settings", () => {
  it("starts a box afresh only for its own choices", () => {
    const page = readFileSync("src/app/app/[orgSlug]/staff/hr-setup/page.tsx", "utf8");
    expect(page.match(/key=\{[^}]*version/g)).toBeNull();
  });
});
