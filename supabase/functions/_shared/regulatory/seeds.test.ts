import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { canonicalUrl } from "./canonical.ts";

const migration = (name: string) =>
  readFileSync(new URL(`../../../migrations/${name}`, import.meta.url), "utf8");

const urlsIn = (sql: string) => [...sql.matchAll(/'(https?:\/\/[^']*)'/g)].map((m) => m[1]);

describe.each([
  ["sources", "20261213003600_reg_sources_seed.sql", 22],
  ["Library candidates", "20261213003700_reg_candidates_seed.sql", 33],
  ["second-batch sources", "20261213004000_reg_sources_seed_batch2.sql", 4],
  ["second-batch Library candidates", "20261213004100_reg_candidates_seed_batch2.sql", 41],
])("seeded %s", (_label, file, count) => {
  const urls = urlsIn(migration(file));

  it("lists the expected number of addresses", () => {
    expect(urls).toHaveLength(count);
  });

  it("uses only https addresses on official hosts, already in canonical form", () => {
    for (const u of urls) expect(canonicalUrl(u), u).toBe(u);
  });
});

describe("seeded Library candidates", () => {
  it("lists each document once, across both batches", () => {
    const urls = [
      ...urlsIn(migration("20261213003700_reg_candidates_seed.sql")),
      ...urlsIn(migration("20261213004100_reg_candidates_seed_batch2.sql")),
    ];
    expect(new Set(urls).size).toBe(urls.length);
  });
});
