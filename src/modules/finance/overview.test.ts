import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import sheet from "../../../scripts/local-app/finance-example.json";
import { foodMargin, KEY_FIGURES, WHYS, type KeyKey } from "./key-figures";
import { keySections, leftOut, planWord, whyWords } from "./key-words";
import {
  againstOf,
  businessOwn,
  dueSoon,
  groupOf,
  OVERVIEW_ROWS,
  hiddenReasons,
  overviewRows,
  placeStatus,
} from "./overview";
import type { Say } from "./pl-words";
import { buildView } from "./profit-loss";
import { LINE_KEYS, lineSection, type Area, type FinRow, type LineKey } from "./statement";

const NOV = "2026-11-01";
const row = (line: string, amountPence: number | null, over: Partial<FinRow> = {}): FinRow =>
  ({
    locationId: "house",
    month: NOV,
    area: "shared",
    line,
    amountPence,
    status: "ok",
    source: "bills",
    ...over,
  }) as FinRow;
const view = (rows: FinRow[], place: string | null = "house", seesPay = true) =>
  buildView(rows, { place, seesPay, inUse: () => ["house"] });
const HOUSE = sheet.rows
  .filter((r) => r[0] === "house")
  .map(([, area, line, pence]) => row(line as string, pence as number, { area: area as Area }));
const swap = (line: string, over: Partial<FinRow>) =>
  HOUSE.map((r) => (r.line === line ? { ...r, ...over } : r));
const t = createTranslator({ locale: "en-GB", messages, namespace: "finance" }) as unknown as Say;

describe("profit this month", () => {
  it("the groups add up to EBITDA, for any amounts, also what only the budget has", () => {
    let n = 11;
    const random = (most: number) => (n = (n * 48_271) % 2_147_483_647) % most;
    const lines = LINE_KEYS.filter(
      (k) => !["below"].includes(lineSection(k)) && k !== "accounts_not_matched",
    );
    for (let i = 0; i < 200; i++) {
      const some = () => lines.filter(() => random(3) > 0).map((k) => row(k, random(5_000_000)));
      const rows = overviewRows(view(some()), view(some()), false);
      for (const of of ["now", "plan"] as const) {
        const [sales, ...costs] = rows.map((r) => r[of]!.pence!);
        const ebitda = costs.pop()!;
        expect(sales - costs.reduce((a, b) => a + b, 0), `round ${i} ${of}`).toBe(ebitda);
      }
      const [sales, ...less] = rows.map((r) => r.against!.pence!);
      const ebitda = less.pop()!;
      expect(sales - less.reduce((a, b) => a + b, 0), `round ${i}`).toBe(ebitda);
    }
  });

  it("the properties and the business itself add up to the EBITDA of the business", () => {
    const own = [row("professional_fees", 240_000, { locationId: null })];
    const rows = [...HOUSE, ...HOUSE.map((r) => ({ ...r, locationId: "kitchen" })), ...own];
    const all = buildView(rows, { place: null, seesPay: true, inUse: () => ["house", "kitchen"] });
    const ebitda = (v: ReturnType<typeof view>) => groupOf(v, "ebitda").pence!;
    const alone = businessOwn(rows, true)!;
    expect(ebitda(alone)).toBe(-240_000);
    expect(2 * ebitda(view(HOUSE)) + ebitda(alone)).toBe(ebitda(all));
    // Nothing of its own, or only depreciation: no row.
    expect(businessOwn(HOUSE, true)).toBeNull();
    expect(businessOwn([row("depreciation", 5, { locationId: null })], true)).toBeNull();
    // A month without a release says so for every place, whether it has pay or not.
    const kept = { locationId: null, status: "hidden", source: "not_released" } as const;
    expect(businessOwn([...HOUSE, row("wages", null, { ...kept, area: "all" })], false)).toBeNull();
    // Its own pay is as hidden as everywhere else.
    const pay = row("wages", null, { locationId: null, status: "hidden", source: "few_people" });
    expect(groupOf(businessOwn([...rows, pay], false)!, "ebitda").word).toBe("hidden");
  });

  it("more sales are better, more costs are worse", () => {
    const cell = (pence: number) => groupOf(view([row("sales_other", pence)]), "sales");
    expect(againstOf("sales", cell(110), cell(100))).toEqual({ pence: 10, verdict: "better" });
    expect(againstOf("stock", cell(110), cell(100))).toEqual({ pence: 10, verdict: "worse" });
    expect(againstOf("shared", cell(90), cell(100))).toEqual({ pence: -10, verdict: "better" });
    expect(againstOf("ebitda", cell(100), cell(100))).toEqual({ pence: 0, verdict: "same" });
  });

  it("a month that is not over is not judged, and a missing amount leaves its group and EBITDA open", () => {
    expect(overviewRows(view(HOUSE), view(HOUSE), true).every((r) => r.against === null)).toBe(
      true,
    );
    const rows = overviewRows(
      view(swap("rent", { amountPence: null, status: "missing" })),
      view(HOUSE),
      false,
    );
    const by = Object.fromEntries(rows.map((r) => [r.key, r.against!.pence]));
    expect(by).toMatchObject({ sales: 0, wages: 0, property: null, ebitda: null });
    expect(rows.map((r) => r.key)).toEqual([...OVERVIEW_ROWS]);
  });
});

describe("one word for a property", () => {
  const plan = (over: number) => view(swap("sales_rooms", { amountPence: over }));
  it("from its EBITDA and its share of wages", () => {
    expect(placeStatus(view(HOUSE), null, false)).toBe("no_budget");
    expect(placeStatus(view(HOUSE), view(HOUSE), false)).toBe("on_budget");
    expect(placeStatus(view(HOUSE), view(HOUSE), true)).toBe("not_over");
    expect(placeStatus(view(HOUSE), plan(8_900_000), false)).toBe("below");
    // 35.3% of sales is a whole point above 34.3%
    expect(
      placeStatus(
        view(HOUSE),
        view(
          HOUSE.map((r) =>
            r.line === "wages" ? { ...r, amountPence: r.amountPence! - 50_000 } : r,
          ),
        ),
        false,
      ),
    ).toBe("wages_high");
    expect(
      placeStatus(view(swap("rent", { amountPence: null, status: "missing" })), view(HOUSE), false),
    ).toBe("incomplete");
  });
  it("nothing about hidden pay, on either side", () => {
    const hidden = (pence: number) =>
      view(
        HOUSE.map((r) =>
          lineSection(r.line) === "wages"
            ? { ...r, amountPence: pence, status: "hidden" as const, source: "few_people" }
            : r,
        ),
        "house",
        false,
      );
    for (const pence of [1, 9_000_000]) {
      expect(placeStatus(hidden(pence), view(HOUSE), false)).toBe("hidden");
      // its own figures show beside this word, so it is not "hidden"
      expect(placeStatus(view(HOUSE), hidden(pence), false)).toBe("budget_hidden");
      expect(hiddenReasons([hidden(pence), view(HOUSE), null])).toEqual(["few_people"]);
      expect(hiddenReasons([view(HOUSE)])).toEqual([]);
      const rows = overviewRows(hidden(pence), view(HOUSE), false);
      for (const key of ["wages", "ebitda"]) {
        const r = rows.find((x) => x.key === key)!;
        expect(r.now.pence).toBeNull();
        expect(r.now.marginBp).toBeNull();
        expect(r.against).toEqual({ pence: null, verdict: null });
      }
    }
  });
});

it("food margin beside the budget", () => {
  expect(foodMargin(view(HOUSE), view(HOUSE))).toEqual({
    now: { value: 6_920 },
    plan: { value: 6_920 },
    unentered: [],
  });
  expect(
    foodMargin(view(HOUSE.filter((r) => r.line !== "sales_food_drink")), null).now.why?.key,
  ).toBe("no_sales");
});

it("bills due soon, the first one first, without credit notes and bills that were taken back", () => {
  const bill = (id: string, due_date: string | null, over = {}) => ({
    id,
    due_date,
    voided_at: null,
    is_credit: false,
    ...over,
  });
  const list = [
    bill("late", "2026-12-25"),
    bill("b", "2027-01-25"),
    bill("a", "2026-12-26"),
    bill("far", "2027-01-26"),
    bill("none", null),
    bill("credit", "2027-01-01", { is_credit: true }),
    bill("void", "2027-01-01", { voided_at: "2026-12-01" }),
  ];
  expect(dueSoon(list, "2026-12-26", "2027-01-25").map((b) => b.id)).toEqual(["a", "b"]);
});

describe("the words of the key figures", () => {
  const names = (id: string) => ({ a: "House", b: "Kitchen" })[id] ?? id;
  it("every figure has a name and a formula, and every reason its words", () => {
    const keys = Object.values(KEY_FIGURES).flatMap((g) => Object.keys(g) as KeyKey[]);
    for (const k of keys) {
      expect(messages.finance.key.names).toHaveProperty(k);
      expect(messages.finance.key.formula).toHaveProperty(k);
    }
    for (const key of WHYS)
      expect(
        whyWords(t, { key, lines: ["rent" as LineKey], places: ["a", "b"], days: 2 }, names),
      ).not.toMatch(/finance\.|[{}]/);
    expect(whyWords(t, { key: "rooms_missing", places: ["a", "b"], days: 3 }, names)).toBe(
      "The hotel system has no figure for 3 nights: House, Kitchen.",
    );
  });

  it("figures with the same reason stand together", () => {
    const why = { value: null, why: { key: "not_over" as const } };
    const rows = [
      { key: "roomRate", unit: "pence", now: why, plan: null, unentered: [], noRooms: [] },
      { key: "revpar", unit: "pence", now: why, plan: null, unentered: [], noRooms: [] },
      {
        key: "roomsSold",
        unit: "bp",
        now: { value: 7_000 },
        plan: null,
        unentered: [],
        noRooms: [],
      },
    ] as never[];
    expect(leftOut(t, rows, names)).toEqual([
      {
        why: messages.finance.key.why.not_over,
        names: ["Average room rate", "Room sales for each room (RevPAR)"],
      },
    ]);
  });

  it("a file has the same words as the page", () => {
    expect(planWord(t, "pence", { value: null, why: { key: "missing" } })).toBe("Not known");
    const [s] = keySections(
      t,
      [
        {
          group: "business",
          rows: [
            {
              key: "gop",
              unit: "pence",
              now: { value: 5_905_090 },
              plan: { value: null, why: { key: "not_set" } },
              unentered: [],
              noRooms: [],
            },
            {
              key: "wages",
              unit: "bp",
              now: { value: null, why: { key: "hidden" } },
              plan: { value: 3_820 },
              unentered: [],
              noRooms: [],
            },
          ],
        },
      ],
      null,
      names,
    );
    expect(s.heading).toBe("Whole business");
    expect(s.rows.map((r) => r.slice(0, 3))).toEqual([
      ["Operating profit (GOP)", "£59,050.90", "Not set"],
      ["Wages", "Hidden", "38.2%"],
    ]);
  });
});
