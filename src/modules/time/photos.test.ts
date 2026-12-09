import { describe, expect, it } from "vitest";
import { groupPhotos } from "./photos";

const row = (over: Partial<Parameters<typeof groupPhotos>[0][number]>) => ({
  id: "p1",
  entry_id: "e1",
  kind: "in" as const,
  taken_at: "2026-12-09T09:00:00Z",
  path: "o/m/p1.jpg",
  no_photo_reason: null,
  purged_at: null,
  ...over,
});

describe("groupPhotos", () => {
  it("puts each entry's events in time order with their signed links", () => {
    const map = groupPhotos(
      [
        row({ id: "p2", kind: "out", taken_at: "2026-12-09T17:00:00Z", path: "o/m/p2.jpg" }),
        row({}),
      ],
      new Map([
        ["o/m/p1.jpg", "https://x/1"],
        ["o/m/p2.jpg", "https://x/2"],
      ]),
    );
    expect(map.get("e1")).toEqual([
      { id: "p1", kind: "in", takenAt: "2026-12-09T09:00:00Z", state: "photo", url: "https://x/1" },
      {
        id: "p2",
        kind: "out",
        takenAt: "2026-12-09T17:00:00Z",
        state: "photo",
        url: "https://x/2",
      },
    ]);
  });

  it("marks no photo, a failed upload and a deleted photo", () => {
    const map = groupPhotos(
      [
        row({ id: "a", path: null, no_photo_reason: "camera_denied" }),
        row({ id: "b", kind: "out", path: null }),
        row({ id: "c", kind: "break_start", path: null, purged_at: "2027-02-10T04:47:00Z" }),
      ],
      new Map(),
    );
    expect(map.get("e1")?.map((p) => [p.id, p.state])).toEqual([
      ["a", "none"],
      ["b", "none"],
      ["c", "deleted"],
    ]);
  });

  it("skips records with no entry", () => {
    expect(groupPhotos([row({ entry_id: null })], new Map()).size).toBe(0);
  });
});
