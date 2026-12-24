import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// A restored build cache once shipped new pages with the previous stylesheet (24/12/2026).
it("never builds from the previous build's saved work", () => {
  expect(readFileSync("next.config.ts", "utf8")).toMatch(
    /turbopackFileSystemCacheForBuild:\s*false/,
  );
});
