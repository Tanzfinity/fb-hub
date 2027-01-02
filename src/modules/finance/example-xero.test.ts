import { describe, expect, it } from "vitest";
import { compare, hereOf, type Compared } from "./link-compare";
import type { ReadAccount, ReadChoices, ReadPart } from "./link-read";
import { choiceKey } from "./link-read";
import type { MatchLine } from "./import/match";
import type { FinRow } from "./statement";

// "The same month in a practice Xero" in docs/FINANCE_EXAMPLE_MONTH.md, worked out there by hand first. The database's side of
// it is supabase/tests/fin_example_xero_test.sql. Never copy an amount from the code into the document.
type Month = [line: MatchLine | null, here: number | null, xero: number | null][];
const HOUSE: Month = [
  ["sales_rooms", 88_200, 88_200],
  ["sales_food_drink", 46_515, 46_515],
  ["sales_events", 6_400, 6_400],
  ["stock_food", 11_240.35, 11_240.35],
  ["stock_drink", 3_105.9, 3_105.9],
  ["wages", 43_940, 43_940],
  ["employer_costs", 5_877.3, 5_877.3],
  ["laundry", 2_960, 2_960],
  ["guest_supplies", 1_260, 1_260],
  ["commissions", 9_702, 9_702],
  ["card_fees", 1_980.45, 1_980.45],
  ["energy", 5_480.2, 5_480.2],
  ["marketing", 1_900, 1_900],
  ["it", 620, null],
  ["cleaning", 840, 840],
  ["repairs", 1_315.4, 1_275.4],
  ["rent", 9_500, 9_500],
  ["business_rates", 3_250, 3_250],
  ["insurance", 980, 980],
];
const KITCHEN: Month = [
  ["sales_food_drink", 59_400, 59_400],
  ["stock_food", 14_850, 15_062.4],
  ["stock_drink", 4_455, 4_455],
  ["wages", 23_660, 23_660],
  ["employer_costs", 3_164.7, 3_164.7],
  ["card_fees", 712.8, 712.8],
  ["energy", 1_690, 1_690],
  ["marketing", 310, 310],
  ["rent", 5_200, 5_200],
  ["business_rates", 1_480, 1_480],
  ["insurance", 410, 410],
];
/** What is not split. A negative cost is the gain. */
const REST: Month = [
  ["it", null, 620],
  ["professional_fees", 2_400, 2_400],
  [null, null, -12.1],
  ["depreciation", 6_250, 6_250],
  ["interest_paid", 1_875.5, 1_875.5],
  ["tax", 4_000, 4_000],
];
const pence = (pounds: number) => Math.round(pounds * 100);

const look = (location: string | null, month: Month, gain: MatchLine | null = null) => {
  const part = { location, part: location === null, now_source: null } as ReadPart;
  const rows = month.flatMap(([line, here]) =>
    here === null
      ? []
      : [
          {
            locationId: location,
            month: "2026-11-01",
            area: "shared",
            line,
            amountPence: pence(here),
            status: "ok",
            source: "bills",
          } as FinRow,
        ],
  );
  const accounts: ReadAccount[] = month.flatMap(([line, , xero]) =>
    xero === null
      ? []
      : [
          {
            location_id: location,
            account_key: line ?? "gain",
            name: line ?? "Bank revaluations",
            section: "expenses",
            amount_pence: pence(line?.startsWith("sales") ? xero : -xero),
            line,
            area: "shared",
          },
        ],
  );
  const choices: ReadChoices = Object.fromEntries(
    accounts.map((a) => {
      const line = (a.line as MatchLine | null) ?? gain;
      return [choiceKey(location, a.account_key), line && { line, area: "shared" as const }];
    }),
  );
  const out = compare(part, hereOf(rows, part, ["house", "kitchen"]), accounts, choices);
  return (key: Compared) => out.find((r) => r.key === key)!;
};

describe("the example month beside the practice Xero", () => {
  it("House: EBITDA 37,163.40 here, 37,823.40 there; 26.3% and 26.8%", () => {
    const at = look("house", HOUSE);
    expect(at("ebitda")).toMatchObject({
      here: { pence: 3_716_340 },
      xero: 3_782_340,
      difference: 66_000,
      margins: { here: 2630, xero: 2680 },
    });
    expect(at("other").difference).toBe(66_000);
  });
  it("Kitchen: 3,467.50 here, 3,255.10 there; 5.8% and 5.5%; the food bill is why", () => {
    const at = look("kitchen", KITCHEN);
    expect(at("ebitda")).toMatchObject({
      here: { pence: 346_750 },
      xero: 325_510,
      difference: -21_240,
      margins: { here: 580, xero: 550 },
    });
    expect(at("stock")).toMatchObject({ difference: -21_240, why: "more_cost_xero" });
  });
  it("not split: no EBITDA while the gain has no line, −3,007.90 after it has one; net −15,133.40 either way", () => {
    const before = look(null, REST);
    expect(before("ebitda")).toMatchObject({ xero: null, why: "not_matched" });
    expect(before("unmatched").xero).toBe(1_210);
    const after = look(null, REST, "other_shared");
    expect(after("ebitda").xero).toBe(-300_790);
    for (const at of [before, after]) expect(at("net").xero).toBe(-1_513_340);
  });
});
