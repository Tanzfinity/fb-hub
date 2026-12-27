import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { pictureOf } from "./month-picture";
import type { SoFar } from "./month-so-far";
import type { Say } from "./pl-words";
import type { FinRow } from "./statement";
import { storyOf } from "./story";

const t = createTranslator({ locale: "en-GB", messages, namespace: "finance" }) as unknown as Say;
const NOV = "2026-11-01";
const row = (line: string, pounds: number | null, over: Partial<FinRow> = {}): FinRow =>
  ({
    locationId: "house",
    month: NOV,
    area: "shared",
    line,
    amountPence: pounds === null ? null : pounds * 100,
    status: "ok",
    source: "bills",
    ...over,
  }) as FinRow;
const food = { area: "food_drink" } as const;
const budget = [
  row("sales_food_drink", 100_000, food),
  row("stock_food", 34_000, food),
  row("wages", 30_000),
  row("energy", 10_000),
];
const actual = [
  row("sales_food_drink", 104_000, food),
  row("stock_food", 36_400, food),
  row("wages", 37_310),
  row("energy", 10_000),
];
const story = (rows: FinRow[], plan: FinRow[] | null, soFar: SoFar | null = null, seesPay = true) =>
  storyOf(t, {
    picture: pictureOf({ month: NOV, place: "house", rows, plan, soFar, seesPay }),
    month: NOV,
    links: { profit: "/p", key: "/k" },
  });

describe("the top of the first screens", () => {
  it("one sentence, what is behind it, and four figures with one wording", () => {
    const s = story(actual, budget);
    expect(s.answer).toBe("November 2026 ended £5,710 below budget.");
    expect(s.why).toBe("Wages are £7,310 over. Sales are £4,000 above.");
    expect(s.figures.map((f) => [f.label, f.value, f.beside, f.against?.words, f.note])).toEqual([
      ["EBITDA", "£20,290", "19.5% of sales", "£5,710 below", undefined],
      ["Sales", "£104,000", undefined, "£4,000 above", undefined],
      ["Wages, share of sales", "35.9%", undefined, "£7,310 over", "Budget 30.0%"],
      [
        "Food and drink margin",
        "65.0%",
        undefined,
        "1.0 points below",
        "Estimate, from what was bought. Budget 66.0%",
      ],
    ]);
  });

  it("a month that is not over says what it is expected to be, and that the rest is at budget", () => {
    const day = "2026-11-10";
    const far: SoFar = {
      month: NOV,
      overTo: day,
      places: [
        {
          locationId: "house",
          lastDay: day,
          missing: [],
          closed: [],
          streams: [
            {
              line: "sales_food_drink",
              pence: 3_500_000,
              days: [{ day, pence: 1 }],
              weekday: null,
            },
          ],
          wages: [
            {
              area: "shared",
              line: "wages",
              pence: 1_100_000,
              status: "estimate",
              source: "clock",
            },
          ],
        },
      ],
    };
    const s = story(
      [
        row("sales_food_drink", 1, { ...food, source: "takings" }),
        row("wages", 1, { status: "estimate", source: "clock" }),
      ],
      budget,
      far,
    );
    expect(s.answer).toMatch(/^November 2026 is expected to end £[\d,]+ above budget\.$/);
    expect(s.why).toContain("The rest of the month is counted at budget.");
    expect(s.figures[0].label).toBe("Expected EBITDA");
    expect(s.figures[1]).toMatchObject({ label: "Sales so far", value: "£35,000" });
    expect(s.figures[2]).toMatchObject({ value: "31.4%" });
  });

  it("wages typed for the month at one property: the share expected, not a month's pay on part of the sales", () => {
    const over = "2026-11-10";
    const stream = (pence: number) => [
      {
        line: "sales_food_drink" as const,
        pence,
        days: [{ day: over, pence }],
        weekday: null,
      },
    ];
    const at = { lastDay: over, missing: [], closed: [] };
    const clock = {
      area: "food_drink" as const,
      line: "wages" as const,
      pence: 1_000_000,
      status: "estimate" as const,
      source: "clock",
    };
    const picture = pictureOf({
      month: NOV,
      place: null,
      seesPay: true,
      rows: [
        row("sales_food_drink", 1, { ...food, source: "takings" }),
        row("sales_food_drink", 1, { ...food, source: "takings", locationId: "boat" }),
        row("wages", 30_000, { locationId: "boat" }),
      ],
      plan: [
        row("sales_food_drink", 200_000, { ...food, locationId: null }),
        row("wages", 60_000, { locationId: null }),
      ],
      soFar: {
        month: NOV,
        overTo: over,
        places: [
          { ...at, locationId: "house", streams: stream(3_333_333), wages: [clock] },
          { ...at, locationId: "boat", streams: stream(3_333_333), wages: [] },
        ],
      },
    });
    const s = storyOf(t, { picture, month: NOV, links: { profit: "/p", key: "/k" } });
    expect(s.figures.find((f) => f.key === "wages")!.value).toBe("30.0%");
  });

  it("without a budget, with something missing, or hidden: it says that and compares nothing", () => {
    const none = story(actual, null);
    expect(none.answer).toBe("November 2026 has no approved budget to compare with.");
    expect(none.figures.every((f) => !f.against)).toBe(true);
    const gap = story([...actual.slice(0, 3), row("energy", null, { status: "missing" })], budget);
    expect(gap.answer).toBe("The profit of November 2026 isn’t known yet.");
    expect(gap.why).toBe("Still missing: Energy and water.");
    expect(gap.figures[0]).toMatchObject({ value: "Not complete", against: undefined });
    const hidden = row("wages", null, { area: "all", status: "hidden", source: "not_released" });
    const shut = story([actual[0], actual[1], hidden, actual[3]], budget, null, false);
    // Nothing to look at would be no first screen: it leads with what this person can see and change.
    expect(shut.answer).toBe("Sales of November 2026 are £4,000 above budget.");
    expect(shut.why).toBe("Stock is £2,400 over. Wages and profit are hidden from you.");
    expect(shut.figures.map((f) => [f.label, f.value, f.against?.words])).toEqual([
      ["Sales", "£104,000", "£4,000 above"],
      ["Food and drink margin", "65.0%", "1.0 points below"],
      ["Stock", "£36,400", "£2,400 over"],
      ["Shared costs", "£10,000", "On budget"],
    ]);
    const unplanned = story([actual[0], actual[1], hidden, actual[3]], null, null, false);
    expect(unplanned.answer).toBe("November 2026 has no approved budget to compare with.");
    expect(unplanned.why).toBe("Wages and profit are hidden from you.");
    expect(JSON.stringify(shut)).not.toContain("37,310");
  });

  it("no food sales: the operating profit takes that place", () => {
    const rooms = { area: "rooms" } as const;
    const s = story([row("sales_rooms", 50, rooms)], [row("sales_rooms", 40, rooms)]);
    expect(s.figures[3]).toMatchObject({
      key: "gop",
      value: "£50",
      against: { words: "£10 above" },
    });
  });
});
