import { describe, expect, it } from "vitest";
import { REG_CATEGORIES } from "./categories";
import { toCards, toHealth, type DashboardRow } from "./shape";

function row(category: string, id: string, at: string): DashboardRow {
  return {
    category,
    item_id: id,
    title: `Item ${id}`,
    authority: "Food Standards Agency",
    doc_type: "guidance",
    status: "verified",
    published_at: at,
    first_seen_at: at,
    latest_version_at: at,
    version_count: 1,
    canonical_url: `https://www.gov.uk/${id}`,
    jurisdictions: ["england"],
  };
}

describe("toCards", () => {
  const rows = [
    row("food_safety", "a", "2026-12-01T10:00:00Z"),
    row("food_safety", "b", "2026-12-09T10:00:00Z"),
    row("food_safety", "c", "2026-12-05T10:00:00Z"),
    row("food_safety", "d", "2026-11-20T10:00:00Z"),
    row("licensing", "e", "2026-12-02T10:00:00Z"),
    row("not_a_category", "z", "2026-12-02T10:00:00Z"),
  ];
  const sources = [{ categories: ["food_safety"], status: "working" as const }];
  const cards = toCards(rows, sources);

  it("returns the 11 areas in order", () => {
    expect(cards.map((c) => c.category)).toEqual([...REG_CATEGORIES]);
  });
  it("keeps at most three items per area, newest first", () => {
    expect(cards[0].items.map((i) => i.id)).toEqual(["b", "c", "a"]);
  });
  it("marks an area with no working source as not monitored", () => {
    expect(cards[0].monitored).toBe(true);
    expect(cards.find((c) => c.category === "licensing")?.monitored).toBe(false);
    expect(cards.find((c) => c.category === "licensing")?.items).toHaveLength(1);
  });
});

describe("toHealth", () => {
  it("counts working and failing sources and finds the last success", () => {
    expect(
      toHealth([
        { status: "working", last_success_at: "2026-12-10T08:00:00Z" },
        { status: "failing", last_success_at: "2026-12-11T08:00:00Z" },
        { status: "blocked", last_success_at: null },
        { status: "disabled", last_success_at: null },
      ]),
    ).toEqual({ lastSuccessAt: "2026-12-11T08:00:00Z", working: 1, failing: 2 });
  });
});
