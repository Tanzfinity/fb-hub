import { describe, expect, it } from "vitest";
import {
  canUse,
  choiceKey,
  isOld,
  matchesToSave,
  peopleToSave,
  startingMatches,
  type LinkReading,
  type ReadAccount,
  type ReadMonth,
} from "./link-read";

const HOUSE = "00000000-0000-4000-8000-000000000001";
const account = (more: Partial<ReadAccount>): ReadAccount => ({
  location_id: HOUSE,
  account_key: "a1",
  name: "Wages",
  section: "expenses",
  amount_pence: -210000,
  line: null,
  area: null,
  ...more,
});
const all = () => ["wages", "sales_food_drink", "sales_rooms", "cleaning"];

describe("the matches of what was read", () => {
  it("a saved match stays, an unknown account gets a suggestion, and each place has its own", () => {
    const accounts = [
      account({ line: "cleaning", area: "shared" }),
      account({ location_id: null }),
      account({ account_key: "a2", name: "Food sales", section: "income", amount_pence: 922005 }),
    ];
    expect(startingMatches(accounts, all)).toEqual({
      [choiceKey(HOUSE, "a1")]: { line: "cleaning", area: "shared" },
      [choiceKey(null, "a1")]: { line: "wages", area: "shared" },
      [choiceKey(HOUSE, "a2")]: { line: "sales_food_drink", area: "food_drink" },
    });
  });
  it("never suggests a line that can't be used there", () => {
    const at = (location: string | null) => (location === null ? all() : []);
    const both = startingMatches([account({}), account({ location_id: null })], at);
    expect(both[choiceKey(HOUSE, "a1")]).toBeNull();
    expect(both[choiceKey(null, "a1")]?.line).toBe("wages");
  });
  it("sends only what differs, with its place", () => {
    const accounts = [
      account({ line: "wages", area: "rooms" }),
      account({ location_id: null, line: "cleaning", area: "shared" }),
      account({ account_key: "a3" }),
      account({ account_key: "a4", line: "left_out", area: "shared" }),
      account({ account_key: "a5", line: "cleaning", area: "shared" }),
    ];
    expect(
      matchesToSave(accounts, {
        [choiceKey(HOUSE, "a1")]: { line: "wages", area: "rooms" },
        [choiceKey(null, "a1")]: { line: "wages", area: "shared" },
        [choiceKey(HOUSE, "a3")]: null,
        [choiceKey(HOUSE, "a4")]: { line: "left_out", area: "shared" },
        [choiceKey(HOUSE, "a5")]: null,
      }),
    ).toEqual([
      { location: null, key: "a1", line: "wages", area: "shared" },
      { location: HOUSE, key: "a5", line: null, area: null },
    ]);
  });
  it("people are told by place", () =>
    expect(
      peopleToSave([
        { location: HOUSE, people: 11 },
        { location: null, people: null },
      ]),
    ).toEqual({ [HOUSE]: 11, business: null }));
});

describe("whether it can be used", () => {
  const link = { blocked: null } as LinkReading;
  const month = {
    problem: null,
    blocked: null,
    state: "waiting",
    parts: [{ state: "new" }, { state: "same" }],
  } as ReadMonth;
  it("only a whole month that is waiting, of a link that isn't blocked", () => {
    expect(canUse(link, month)).toBe(true);
    expect(canUse({ ...link, blocked: "B does not belong to A." }, month)).toBe(false);
    expect(canUse(link, { ...month, problem: "does_not_add_up" })).toBe(false);
    expect(canUse(link, { ...month, blocked: "B closed in May 2026." })).toBe(false);
    for (const state of ["same", "left_out", "locked", "empty", "not_read"] as const)
      expect(canUse(link, { ...month, state })).toBe(false);
    const closed = [{ ...month.parts[0], state: "closed" as const }];
    expect(canUse(link, { ...month, parts: closed })).toBe(false);
  });
  it("out of date after 3 days, or when it was never read", () => {
    const now = new Date("2027-01-04T02:15:00Z");
    expect(isOld("2027-01-01T02:14:00Z", now)).toBe(true);
    expect(isOld("2027-01-01T02:15:00Z", now)).toBe(false);
    expect(isOld(null, now)).toBe(true);
  });
});

describe("the names that Xero gives a new UK business", () => {
  it.each([
    ["Bank Fees", "expenses", undefined],
    ["Light, Power, Heating", "expenses", "energy"],
    ["Printing & Stationery", "expenses", "admin"],
    ["Audit & Accountancy fees", "expenses", "professional_fees"],
    ["Employers National Insurance", "expenses", "employer_costs"],
    ["Interest Income", "other_income", "interest_received"],
    // nothing that says which
    ["General Expenses", "expenses", undefined],
    ["Sales", "income", undefined],
  ])("%s, %s: %s", (name, section, line) => {
    const a = {
      location_id: null,
      account_key: "k",
      name,
      section,
      amount_pence: 1,
      line: null,
      area: null,
    };
    expect(startingMatches([a], () => [line ?? "sales_rooms"])["/k"]?.line).toBe(line);
  });
});
