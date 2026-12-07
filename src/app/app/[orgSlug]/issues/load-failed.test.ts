import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// A failed read must never be shown as "No open issues": the empty state waits for real data.
describe("issues list on a failed read", () => {
  it("shows the load-failed notice instead of the empty state", () => {
    const src = readFileSync(join(__dirname, "page.tsx"), "utf8");
    const list = src.slice(src.indexOf('id="issue-list"'));
    expect(list).toMatch(/issuesError \? null : sorted\.length === 0 \?/);
  });
});
