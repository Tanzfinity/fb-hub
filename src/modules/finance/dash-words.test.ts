import { describe, expect, it } from "vitest";
import { changesOf, largestLine, pounds, salesTo, signedPounds, trendScale } from "./dash-words";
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

it("whole pounds, with a real minus and never minus nothing", () => {
  expect([pounds(6_210_049), pounds(-750_000), pounds(-20)]).toEqual(["£62,100", "−£7,500", "£0"]);
  expect([signedPounds(740_000), signedPounds(-731_000), signedPounds(0)]).toEqual([
    "+£7,400",
    "−£7,310",
    "£0",
  ]);
});

describe("what changed the profit", () => {
  const plan = view([
    row("sales_rooms", 1000, { area: "rooms" }),
    row("energy", 300),
    row("cleaning", 100),
  ]);
  it("each group as it changes the profit, and together the whole difference", () => {
    const now = view([
      row("sales_rooms", 1200, { area: "rooms" }),
      row("energy", 450),
      row("cleaning", 60),
      row("wages", 90),
    ]);
    const list = changesOf(now, plan);
    expect(list.map((c) => [c.key, c.pence])).toEqual([
      ["sales", 200],
      ["wages", -90],
      ["shared", -110],
    ]);
    expect(largestLine(now, plan, "shared")).toEqual({ line: "energy", pence: 150 });
    expect(largestLine(plan, now, "wages")).toBeNull();
  });
  it("a group that is not known has no amount", () => {
    const now = view([
      row("sales_rooms", 1200, { area: "rooms" }),
      row("energy", null, { status: "missing" }),
    ]);
    expect(changesOf(now, plan)[1]).toMatchObject({ key: "shared", pence: null });
  });
});

it("how far the sales are in, and where they are behind", () => {
  const at = (lastDay: string, missing: number, closed = false) => ({
    locationId: `${lastDay}${missing}`,
    lastDay,
    missing: Array.from({ length: missing }, (_, i) => ({
      day: `2026-12-0${i + 1}`,
      sales: ["sales_rooms" as const],
    })),
    closed: [],
    streams: closed
      ? []
      : [
          {
            line: "sales_rooms" as const,
            pence: 1,
            days: [{ day: "2026-12-01", pence: 1 }],
            weekday: null,
          },
        ],
    wages: null,
  });
  const far = (...places: ReturnType<typeof at>[]) => ({
    month: "2026-12-01",
    overTo: "2026-12-26",
    places,
  });
  expect(salesTo(far(at("2026-12-26", 0), at("2026-12-26", 0), at("2026-12-24", 2)))).toEqual({
    day: "2026-12-26",
    there: 2,
    of: 3,
    missing: 2,
  });
  // a place that sells nothing by day is not behind
  expect(salesTo(far(at("2026-12-26", 0, true)))).toBeNull();
});

it("the axis of the trend holds losses, the budget and nothing at all", () => {
  expect(trendScale([9_600_000, 5_000_000])).toEqual({
    min: 0,
    max: 10_000_000,
    ticks: [0, 2_500_000, 5_000_000, 7_500_000, 10_000_000],
  });
  const loss = trendScale([-1_200_000, 4_000_000]);
  expect(loss.min).toBeLessThanOrEqual(-1_200_000);
  expect(loss.max).toBeGreaterThanOrEqual(4_000_000);
  expect(loss.ticks).toContain(0);
  expect(trendScale([]).max).toBeGreaterThan(0);
});
