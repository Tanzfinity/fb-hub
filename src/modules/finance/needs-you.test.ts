import { describe, expect, it } from "vitest";
import { needsYou } from "./needs-you";
import { buildView } from "./profit-loss";
import type { FinRow } from "./statement";

const row = (line: string, amountPence: number | null, over: Partial<FinRow> = {}): FinRow =>
  ({
    locationId: "house",
    month: "2026-11-01",
    area: "shared",
    line,
    amountPence,
    status: "ok",
    source: "bills",
    ...over,
  }) as FinRow;
const view = (rows: FinRow[]) =>
  buildView(rows, { place: "house", seesPay: true, inUse: () => ["house"] });
const place = (id: string, now: FinRow[], plan: FinRow[] | null) => ({
  id,
  now: view(now),
  plan: plan && view(plan),
});

describe("needs you", () => {
  // The November of the example business: only the wages, £661 over, were listed before.
  const plan = [
    row("sales_rooms", 5_000_000, { area: "rooms" }),
    row("wages", 1_500_000),
    row("energy", 1_000_000),
    row("rent", 500_000),
  ];
  const now = [
    row("sales_rooms", 5_398_800, { area: "rooms" }),
    row("wages", 1_566_100),
    row("energy", 1_818_900),
    row("rent", 500_000),
  ];

  it("V6: shared costs £8,189 over come first, then EBITDA £4,862 below, then wages £661 over", () => {
    expect(needsYou([place("house", now, plan)], 25_000)).toEqual({
      list: [
        { placeId: "house", key: "shared", pence: 818_900 },
        { placeId: "house", key: "ebitda", pence: 486_200 },
        { placeId: "house", key: "wages", pence: 66_100 },
      ],
      more: 0,
    });
  });

  it("from the amount that the business chose, and never what is better than the budget", () => {
    expect(needsYou([place("house", now, plan)], 66_101).list.map((x) => x.key)).toEqual([
      "shared",
      "ebitda",
    ]);
    expect(needsYou([place("house", plan, now)], 0).list).toEqual([]);
  });

  it("at most five, the largest of every property first, and how many more there are", () => {
    const all = ["a", "b", "c"].map((id, i) =>
      place(id, [...now, row("admin", 100_000 * (i + 1))], [...plan, row("admin", 0)]),
    );
    const { list, more } = needsYou(all, 25_000);
    expect(list).toHaveLength(5);
    expect(list[0]).toMatchObject({ placeId: "c", key: "shared", pence: 1_118_900 });
    expect(list.map((x) => x.pence)).toEqual(list.map((x) => x.pence).sort((a, b) => b - a));
    expect(more).toBe(4);
  });

  it("nothing about what is hidden, missing or without a budget", () => {
    const hidden = row("wages", null, { area: "all", status: "hidden", source: "not_released" });
    const open = [...now.filter((r) => r.line !== "wages"), hidden];
    expect(needsYou([place("house", open, plan)], 0).list.map((x) => x.key)).toEqual(["shared"]);
    expect(needsYou([place("house", now, null)], 0)).toEqual({ list: [], more: 0 });
  });
});
