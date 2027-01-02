import { describe, expect, it } from "vitest";
import {
  addsUp,
  closedDifference,
  compare,
  differsSince,
  firstPlace,
  hasWages,
  hereOf,
  isUnlike,
  mayDo,
  readingsOf,
  startingPlaces,
  type Compared,
} from "./link-compare";
import {
  choiceKey,
  startingMatches,
  type LinkReading,
  type ReadAccount,
  type ReadMonth,
  type ReadPart,
} from "./link-read";
import { accountsNeeds, changedSinceUsed } from "./needs-you";
import type { FinRow } from "./statement";

const HOUSE = "house";
const row = (line: string, pounds: number | null, over: Partial<FinRow> = {}): FinRow =>
  ({
    locationId: HOUSE,
    month: "2026-11-01",
    area: "shared",
    line,
    amountPence: pounds === null ? null : pounds * 100,
    status: "ok",
    source: "bills",
    ...over,
  }) as FinRow;
const account = (name: string, line: string | null, pounds: number): ReadAccount => ({
  location_id: HOUSE,
  account_key: name,
  name,
  section: pounds > 0 ? "income" : "expenses",
  amount_pence: pounds * 100,
  line,
  area: line === null ? null : "shared",
});
const part = (over: Partial<ReadPart> = {}): ReadPart => ({
  location: HOUSE,
  part: false,
  state: "new",
  accounts: 9,
  not_matched: 0,
  pence: 1_181_000,
  left_out: 0,
  left_out_pence: 0,
  now_source: null,
  now_pence: null,
  now_people: null,
  difference_pence: null,
  ...over,
});
const look = (
  here: FinRow[],
  accounts: ReadAccount[],
  over: Partial<ReadPart> = {},
  unlike = false,
) => {
  const rows = compare(
    part(over),
    hereOf(here, part(over), [HOUSE]),
    accounts,
    startingMatches(accounts, () => []),
    unlike,
  );
  return (key: Compared) => rows.find((r) => r.key === key);
};

// Drawing 2, "November against Xero": Oakmere House.
const TAVENTRA = [
  row("sales_rooms", 120_000, { area: "rooms" }),
  row("sales_food_drink", 64_200, { area: "food_drink" }),
  row("stock_food", 46_050, { area: "food_drink", source: "stock_counted" }),
  row("wages", 50_400, { source: "clock" }),
  row("employer_costs", 8_000, { status: "estimate", source: "clock" }),
  row("laundry", 9_300),
  row("energy", 40_000),
  row("rent", 12_000),
];
const XERO = [
  account("Room sales", "sales_rooms", 120_000),
  account("Restaurant and bar sales", "sales_food_drink", 64_200),
  account("Food purchases", "stock_food", -46_610),
  account("Wages and salaries", "wages", -50_400),
  account("Employer NI", "employer_costs", -8_780),
  account("Linen hire", "laundry", -9_300),
  account("Light and heat", "energy", -40_000),
  account("Rent", "rent", -12_000),
  account("Depreciation", "depreciation", -5_300),
];

describe("the month here beside Xero, with the numbers of the drawing", () => {
  it("line by line, with the difference and why", () => {
    const at = look(TAVENTRA, XERO);
    const told = (key: Compared) => {
      const r = at(key)!;
      return [r.here?.pence ?? r.here?.word, r.xero, r.difference, r.why];
    };
    expect(told("sales")).toEqual([18_420_000, 18_420_000, 0, null]);
    expect(told("stock")).toEqual([-4_605_000, -4_661_000, -56_000, "more_cost_xero"]);
    expect(told("wages")).toEqual([-5_840_000, -5_918_000, -78_000, "estimate_wages"]);
    expect(told("other")).toEqual([-4_930_000, -4_930_000, 0, null]);
    expect(told("property")).toEqual([-1_200_000, -1_200_000, 0, null]);
    expect(told("ebitda")).toEqual([1_845_000, 1_711_000, -134_000, null]);
    expect(at("ebitda")!.margins).toEqual({ here: 1000, xero: 930 });
    expect(told("below")).toEqual(["none", -530_000, null, "only_xero"]);
    expect(told("net")).toEqual(["incomplete", 1_181_000, null, null]);
    expect(at("unmatched")).toBeUndefined();
    expect(at("leftOut")).toBeUndefined();
  });

  it("an account without a line counts in the net profit, is a row of its own and is the first reason", () => {
    const at = look(
      TAVENTRA,
      XERO.map((a) => (a.name === "Linen hire" ? { ...a, name: "Sundry", line: null } : a)),
    );
    expect(at("unmatched")!.xero).toBe(-930_000);
    expect(at("other")).toMatchObject({ difference: 930_000, why: "not_matched" });
    expect(at("ebitda")).toMatchObject({ xero: null, difference: null, why: "not_matched" });
    expect(at("net")!.xero).toBe(1_181_000);
  });

  it("an account without a line is not the reason of a difference that is larger than it", () => {
    const at = look(
      TAVENTRA,
      XERO.map((a) => (a.name === "Linen hire" ? { ...a, line: null } : a)).map((a) =>
        a.name === "Food purchases" ? { ...a, amount_pence: -100 } : a,
      ),
    );
    expect(at("stock")!.why).toBe("more_cost_here");
    expect(at("other")!.why).toBe("not_matched");
  });

  it("an account that is left out stands apart, and the net profit is still Xero's", () => {
    const at = look(TAVENTRA, [...XERO, account("VAT", "left_out", -100)]);
    expect(at("leftOut")!.xero).toBe(-10_000);
    expect(at("net")!.xero).toBe(1_171_000);
  });

  it("a property whose figures are inside accounts of the whole business: nobody says that nothing was entered", () => {
    const whole = row("sales_food_drink", 14_000, { locationId: null, source: "accounts" });
    const at = look([whole], XERO);
    for (const key of ["sales", "wages", "ebitda", "net"] as const)
      expect(at(key), key).toMatchObject({
        here: { pence: null, word: "whole" },
        difference: null,
        why: null,
      });
    // a cost of the business itself holds no property
    expect(look([row("admin", 100, { locationId: null })], XERO)("sales")!.here!.word).toBe("none");
  });

  it("what one side does not have is not £0.00", () => {
    const at = look(
      TAVENTRA,
      XERO.filter((a) => a.name !== "Rent"),
    );
    expect(at("property")).toMatchObject({ xero: null, difference: null, why: "not_in_xero" });
    const nothing = look([], XERO);
    expect(nothing("sales")).toMatchObject({ here: { pence: null, word: "none" } });
    expect(nothing("ebitda")).toMatchObject({ here: { pence: null }, difference: null });
    const empty = look(TAVENTRA, []);
    for (const key of ["sales", "ebitda", "net"] as const)
      expect(empty(key)).toMatchObject({ xero: null, difference: null });
  });

  it("says what is known about where the figures here came from", () => {
    const sales = [row("sales_rooms", 100, { area: "rooms" })];
    const more = [account("Room sales", "sales_rooms", 120)];
    expect(look(sales, more)("sales")!.why).toBe("more_sales_xero");
    expect(
      look(more.length ? [row("sales_rooms", 130, { area: "rooms" })] : [], more)("sales")!.why,
    ).toBe("more_sales_here");
    expect(look([row("wages", 50)], [account("Wages", "wages", -40)])("wages")!.why).toBe(
      "more_wages_here",
    );
    expect(look(sales, more, { now_source: "link" })("sales")!.why).toBe("changed");
    expect(look(sales, more, { now_source: "file" })("sales")!.why).toBe("spreadsheet");
    expect(look([row("rent", 50)], [account("Rent", "rent", -40)])("property")!.why).toBe(
      "more_cost_here",
    );
    expect(look([row("stock_food", 50)], [account("Food", "stock_food", -60)])("stock")!.why).toBe(
      "more_cost_xero",
    );
    expect(
      look(
        [row("stock_food", 50, { status: "estimate" })],
        [account("Food", "stock_food", -60)],
      )("stock")!.why,
    ).toBe("estimate_stock");
    expect(
      look(
        [row("energy", 50), row("cleaning", null, { status: "not_entered" })],
        [account("Gas", "energy", -60)],
      )("other")!.why,
    ).toBe("partial");
  });

  it("with several companies the business itself is not like for like: nothing is compared", () => {
    expect(isUnlike(part({ location: null }), 2)).toBe(true);
    expect(isUnlike(part({ location: null }), 1)).toBe(false);
    expect(isUnlike(part(), 2)).toBe(false);
    const at = look(TAVENTRA, XERO, {}, true);
    for (const key of ["sales", "stock", "ebitda", "below"] as const)
      expect(at(key)).toMatchObject({ difference: null, why: null });
    expect(at("stock")!.xero).toBe(-4_661_000);
  });
});

describe("what is here, for each place", () => {
  const all = [
    row("sales_rooms", 100, { area: "rooms" }),
    row("sales_rooms", 30, { area: "rooms", locationId: "coach" }),
    row("marketing", 20, { locationId: null }),
  ];
  it("the rest of a split is what the business itself pays, the whole company is all of it", () => {
    expect(hereOf(all, { location: HOUSE, part: false }, [HOUSE, "coach"]).sales.pence).toBe(
      10_000,
    );
    const rest = hereOf(all, { location: null, part: true }, [HOUSE, "coach"]);
    expect([rest.sales.word, rest.other.pence]).toEqual(["none", -2_000]);
    const whole = hereOf(all, { location: null, part: false }, [HOUSE, "coach"]);
    expect([whole.sales.pence, whole.other.pence]).toEqual([13_000, -2_000]);
  });
  it("a cost that somebody said is nothing is £0.00", () => {
    expect(
      hereOf([row("rent", 0)], { location: HOUSE, part: false }, [HOUSE]).property,
    ).toMatchObject({ pence: 0, word: "ok" });
  });
});

const month = (over: Partial<ReadMonth> = {}): ReadMonth => ({
  read: "r",
  month: "2026-11-01",
  read_at: "2026-12-31T02:14:00Z",
  changed_at: null,
  seen: "s",
  own_pence: 1_590_000,
  problem: null,
  difference_pence: null,
  blocked: null,
  state: "waiting",
  parts: [
    part(),
    part({ location: "coach", pence: 624_000 }),
    part({ location: null, part: true, pence: -215_000 }),
  ],
  ...over,
});
const link = (over: Partial<LinkReading> = {}): LinkReading => ({
  link: "l",
  company: "c",
  company_name: "Oakmere Hotels Ltd",
  provider: "xero",
  external_name: "Oakmere Hotels",
  status: "connected",
  use_figures: "ask",
  used: true,
  read_at: "2026-12-31T02:14:00Z",
  reading: false,
  read_again_at: null,
  problem: null,
  blocked: null,
  off: null,
  split: null,
  all_at: null,
  all_at_name: null,
  months: [month()],
  ...over,
});

describe("does it add up", () => {
  it("£11,810 and £6,240 less £2,150 is Xero's own £15,900", () => {
    expect(addsUp(month())).toMatchObject({ own: 1_590_000, agrees: true });
    expect(addsUp(month({ own_pence: 1_590_001 })).agrees).toBe(false);
  });
  it("a place without accounts is missing, and a month without any has no net profit", () => {
    const m = month({ own_pence: 0, parts: [part({ pence: null, accounts: 0 })] });
    expect(addsUp(m)).toMatchObject({ own: null, agrees: false });
  });
  it("accounts that have no successor are no part of it", () => {
    const m = month({ parts: [...month().parts, part({ location: "old", state: "ends" })] });
    expect(addsUp(m).parts).toHaveLength(3);
  });
  it("a month closed on Taventra Hub's own figures is not different since", () => {
    const of = (now_source: ReadPart["now_source"]) =>
      differsSince({ parts: [part({ state: "locked", now_source, difference_pence: 4_500 })] });
    expect([of(null), of("link"), of("file")]).toEqual([false, true, true]);
  });
  it("a closed month is £45 different, or only different when no amount says it", () => {
    const of = (...d: (number | null)[]) =>
      closedDifference({
        parts: d.map((difference_pence) => part({ state: "locked", difference_pence })),
      });
    expect(of(4_500)).toBe(4_500);
    expect(of(4_500, -4_500)).toBeNull();
    expect(of(4_500, null)).toBeNull();
  });
});

describe("what may be done", () => {
  it("only a whole month that waits can be used, and the same figures can still be matched", () => {
    expect(mayDo(link(), month())).toBe("use");
    expect(mayDo(link(), month({ state: "same" }))).toBe("match");
    expect(mayDo(link({ blocked: "Coach House belongs to another company." }), month())).toBeNull();
    for (const over of [
      { state: "locked" },
      { state: "empty" },
      { state: "not_read" },
      { problem: "does_not_add_up" },
      { state: "same", problem: "unreadable" },
      { parts: [part({ state: "closed" })] },
    ] as Partial<ReadMonth>[])
      expect(mayDo(link(), month(over))).toBeNull();
  });
  it("a month with accounts left out is in use: its matches can change, its figures are not new", () => {
    const m = month({ state: "left_out", parts: [part({ state: "left_out", left_out: 1 })] });
    expect(mayDo(link(), m)).toBe("match");
    expect(closedDifference({ parts: [part({ state: "left_out", difference_pence: null })] })).toBe(
      null,
    );
    expect(
      closedDifference({
        parts: [
          part({ state: "left_out", difference_pence: 0 }),
          part({ state: "locked", now_source: "link", difference_pence: 4_500 }),
        ],
      }),
    ).toBe(4_500);
  });
  it("a month that is blocked by itself can be neither used nor matched", () => {
    const blocked = "The Lodge has costs of its own in this month.";
    expect(mayDo(link(), month({ blocked }))).toBe(null);
    expect(mayDo(link(), month({ blocked, state: "same" }))).toBe(null);
  });
  it("asks for the people only where there are wages", () => {
    const choices = { [choiceKey(HOUSE, "Wages")]: { line: "wages", area: "shared" } as const };
    const list = [account("Wages", null, -5)];
    expect(hasWages(list, choices, HOUSE)).toBe(true);
    expect(hasWages(list, choices, "coach")).toBe(false);
    expect(hasWages(list, {}, HOUSE)).toBe(false);
  });
  it("a suggestion uses the kind of account in Xero", () => {
    const a = (section: string) => ({ ...account("Food", null, 1), section });
    const line = (section: string) =>
      startingMatches([a(section)], () => ["sales_food_drink", "stock_food"])[
        choiceKey(HOUSE, "Food")
      ]?.line;
    expect(line("income")).toBe("sales_food_drink");
    expect(line("cost_of_sales")).toBe("stock_food");
  });
});

describe("the place that a month starts with", () => {
  const house = part({ state: "same" });
  const coach = part({ location: "coach", state: "left_out" });
  const rest = part({ location: null, part: true, state: "replaces" });
  it("is the one chosen at the top, unless only another one is different", () => {
    expect(firstPlace([house, coach, rest], HOUSE)).toBe(rest);
    expect(firstPlace([house, coach], "coach")).toBe(coach);
    expect(firstPlace([part(), coach, rest], HOUSE)).toMatchObject({ location: HOUSE });
    expect(firstPlace([part({ state: "locked" }), rest], null)).toMatchObject({ location: HOUSE });
    expect(firstPlace([house, coach], null)).toBe(house);
  });
});

describe("the property of each part in Xero", () => {
  const split = {
    id: "c1",
    name: "Location",
    options: [
      { id: "o1", name: " oakmere house" },
      { id: "o2", name: "Head office" },
    ],
  };
  const places = [{ id: HOUSE, name: "Oakmere House" }];
  it("is the saved one, else the one with the same name, and otherwise nobody guesses", () => {
    expect(startingPlaces(split, null, places)).toEqual({ o1: HOUSE, o2: "" });
    const saved = { id: "c1", name: "Location", options: [{ id: "o2", name: "", location: "x" }] };
    expect(startingPlaces(split, saved, places)).toEqual({ o1: "", o2: "x" });
  });
});

describe("needs you", () => {
  const of = (...months: ReadMonth[]) =>
    accountsNeeds({ hidden: false, links: [link({ months })] }, "2026-12-01");
  it("names the newest month that waits, and how many more", () => {
    expect(of(month(), month({ month: "2026-10-01" }))).toEqual([
      { kind: "figures", link: "l", company: "Oakmere Hotels Ltd", month: "2026-11-01", more: 1 },
    ]);
  });
  it("says nothing of the month that runs, of a closed one, or of one that agrees", () => {
    expect(
      of(
        month({ month: "2026-12-01" }),
        month({ state: "locked" }),
        month({ state: "same" }),
        month({ problem: "unreadable" }),
      ),
    ).toEqual([]);
  });
  it("accounts in use without a line", () => {
    expect(of(month({ state: "same", parts: [part({ not_matched: 2 })] }))).toMatchObject([
      { kind: "unmatched", month: "2026-11-01", more: 0 },
    ]);
  });
  it("figures that can't be used as they are split are said once, without a month", () => {
    const blocked = "The Lodge is no longer there. Choose again how the accounts are split.";
    const stuck = { kind: "stuck", link: "l", company: "Oakmere Hotels Ltd", month: null, more: 0 };
    expect(accountsNeeds({ hidden: false, links: [link({ blocked })] }, "2026-12-01")).toEqual([
      stuck,
    ]);
    const gone = link({ problem: "split_gone", months: [] });
    expect(accountsNeeds({ hidden: false, links: [gone] }, "2026-12-01")).toEqual([stuck]);
  });
  it("a connection that stopped working is said to everybody who manages Finance, before anything else of it", () => {
    const lost = { kind: "signIn", link: "l", company: "Oakmere Hotels Ltd", month: null, more: 0 };
    const at = (over: Partial<LinkReading>) =>
      accountsNeeds(
        { hidden: false, links: [link({ status: "sign_in_again", ...over })] },
        "2026-12-01",
      );
    expect(at({})[0]).toEqual(lost);
    expect(at({ months: undefined })).toEqual([lost]);
    // nobody can sign in again while it is switched off
    expect(at({ off: "business", months: undefined })).toEqual([]);
  });
  it("somebody who can't see pay is told nothing, not even that there is something", () => {
    const hidden = link({ months: undefined });
    expect(accountsNeeds({ hidden: true, links: [hidden] }, "2026-12-01")).toEqual([]);
    expect(accountsNeeds(null, "2026-12-01")).toEqual([]);
  });
});

describe("a closed month whose accounts went to other places since", () => {
  const whole = part({
    location: null,
    part: true,
    state: "locked",
    now_source: "link",
    accounts: 0,
    pence: null,
    difference_pence: -677_217,
  });
  it("says that it is different, and no amount: what moved is not a difference", () => {
    expect(closedDifference({ parts: [part({ state: "new" }), whole] })).toBeNull();
    expect(
      closedDifference({
        parts: [{ ...whole, accounts: 2, difference_pence: -10_000 }, part({ state: "new" })],
      }),
    ).toBe(-10_000);
    expect(
      closedDifference({
        parts: [
          part({ state: "replaces", difference_pence: 500 }),
          { ...whole, accounts: 2, difference_pence: -10_000 },
        ],
      }),
    ).toBe(-10_000);
  });
});

describe("before a month is closed", () => {
  const places = (...parts: ReadPart[]) =>
    changedSinceUsed(
      { hidden: false, links: [link({ months: [month({ parts })] })] },
      "2026-11-01",
    );
  it("names the places whose accounts in use are different in Xero now", () => {
    expect(
      places(
        part({ state: "replaces", now_source: "link" }),
        part({ location: "coach", state: "same", now_source: "link" }),
        part({ location: null, state: "ends", now_source: "link" }),
      ),
    ).toEqual([HOUSE, null]);
  });
  it("is silent where the figures here or a spreadsheet count, in another month, and without pay access", () => {
    expect(
      places(part(), part({ location: "coach", state: "replaces", now_source: "file" })),
    ).toEqual([]);
    const w = {
      hidden: false,
      links: [
        link({
          months: [
            month({
              month: "2026-10-01",
              parts: [part({ state: "replaces", now_source: "link" })],
            }),
          ],
        }),
      ],
    };
    expect(changedSinceUsed(w, "2026-11-01")).toEqual([]);
    expect(
      changedSinceUsed({ hidden: true, links: [link({ months: undefined })] }, "2026-11-01"),
    ).toEqual([]);
    expect(changedSinceUsed(null, "2026-11-01")).toEqual([]);
  });
});

describe("where the accounts came from", () => {
  const at = new Date("2027-01-03T02:14:00Z");
  const now = { month: "2027-01-01", at };
  const place = (read_at: string, over = {}) => ({
    location_id: HOUSE as string | null,
    month: "2026-11-01",
    read_at,
    live: true,
    ...over,
  });
  it("is out of date after three days and not before", () => {
    expect(readingsOf([place("2026-12-31T02:14:00Z")], null, now)[0].state).toBe("fresh");
    expect(readingsOf([place("2026-12-31T02:13:00Z")], null, now)[0].state).toBe("old");
  });
  it("names the reading longest ago, and only of the place on the page", () => {
    const list = [
      place("2027-01-02T02:14:00Z"),
      place("2026-12-20T02:14:00Z", { location_id: "coach" }),
    ];
    expect(readingsOf(list, null, now)).toEqual([{ readAt: "2026-12-20T02:14:00Z", state: "old" }]);
    expect(readingsOf(list, HOUSE, now)[0].state).toBe("fresh");
    expect(readingsOf(list, "other", now)).toEqual([]);
  });
  it("what is disconnected is no longer updated, beside what still is", () => {
    const list = [place("2027-01-02T02:14:00Z"), place("2026-12-20T02:14:00Z", { live: false })];
    expect(readingsOf(list, null, now).map((r) => r.state)).toEqual(["fresh", "ended"]);
  });
  it("a month from before the last 14 is not read again, so it is not out of date", () => {
    const old = (month: string) =>
      readingsOf([place("2026-12-01T02:14:00Z", { month })], null, now);
    expect(old("2025-11-01")[0].state).toBe("fresh");
    expect(old("2025-12-01")[0].state).toBe("old");
  });
});
