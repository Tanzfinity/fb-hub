import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The hero reads "50+" from OPEN_LIMIT; the open-issues query must stop at the same number.
describe("handovers open-issues limit", () => {
  it("uses OPEN_LIMIT for the query and for the hero, with no other limit on that query", () => {
    const src = readFileSync(join(__dirname, "page.tsx"), "utf8");
    const query = src.slice(
      src.indexOf('.from("handover_items")'),
      src.indexOf(": Promise.resolve"),
    );
    expect(query).toContain(".limit(OPEN_LIMIT)");
    expect(query).not.toMatch(/\.limit\(\d+\)/);
    expect(src).toMatch(/cappedTotal\(\{ open: open\.length \}, \{ open: OPEN_LIMIT \}\)/);
  });
});
