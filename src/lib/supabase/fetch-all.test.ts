import { describe, expect, it } from "vitest";
import { PostgrestError } from "@supabase/supabase-js";
import { fetchAll, fetchAllInWindows, PAGE_SIZE } from "./fetch-all";

const table = (n: number) => Array.from({ length: n }, (_, i) => i);
const source = (rows: number[]) => {
  const calls: [number, number][] = [];
  const page = (from: number, to: number) => {
    calls.push([from, to]);
    return Promise.resolve({ data: rows.slice(from, to + 1), error: null });
  };
  return { page, calls };
};

describe("fetchAll", () => {
  it("reads every page past the 1,000-row limit", async () => {
    const rows = table(PAGE_SIZE * 2 + 5);
    const { page, calls } = source(rows);
    const r = await fetchAll(page);
    expect(r.data).toEqual(rows);
    expect(calls).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });

  it("asks once more after an exactly full page", async () => {
    const { page, calls } = source(table(PAGE_SIZE));
    expect((await fetchAll(page)).data).toHaveLength(PAGE_SIZE);
    expect(calls).toHaveLength(2);
  });

  it("returns the error and no rows when a page fails", async () => {
    const error = new PostgrestError({ message: "boom", details: "", hint: "", code: "X" });
    const r = await fetchAll(() => Promise.resolve({ data: null, error }));
    expect(r).toEqual({ data: null, error });
  });
});

describe("fetchAllInWindows", () => {
  it("splits the range into back-to-back windows and keeps their order", async () => {
    const seen: [string, string][] = [];
    const r = await fetchAllInWindows(
      "2026-01-01T00:00:00.000Z",
      "2026-01-05T00:00:00.000Z",
      2,
      (a, b) => {
        seen.push([a, b]);
        return Promise.resolve({ data: [a], error: null });
      },
    );
    expect(seen).toEqual([
      ["2026-01-01T00:00:00.000Z", "2026-01-03T00:00:00.000Z"],
      ["2026-01-03T00:00:00.000Z", "2026-01-05T00:00:00.000Z"],
    ]);
    expect(r.data).toEqual(["2026-01-01T00:00:00.000Z", "2026-01-03T00:00:00.000Z"]);
  });

  it("returns nothing for an empty range", async () => {
    const r = await fetchAllInWindows("2026-01-05T00:00:00Z", "2026-01-05T00:00:00Z", 4, () => {
      throw new Error("not called");
    });
    expect(r).toEqual({ data: [], error: null });
  });
});
