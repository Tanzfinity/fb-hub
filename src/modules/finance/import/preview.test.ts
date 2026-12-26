import { describe, expect, it } from "vitest";
import { parseCsv } from "@/lib/spreadsheet-parse";
import { LEFT_OUT, matchOf } from "./match";
import { parseAccounts, type ParsedAccounts } from "./parse";
import {
  confirmation,
  effectsOf,
  monthEffects,
  linesNotMine,
  monthsOf,
  startingChoices,
  type ImportCheck,
} from "./preview";

const DEC = "2026-12-01";
const parsed = (csv: string) =>
  parseAccounts(parseCsv(csv), { today: "2026-12-26", month: null }) as ParsedAccounts;
const check: ImportCheck = {
  seen: "x",
  months: [{ month: DEC, state: "new", imported_at: null }],
  matches: [],
};
const ALL = ["wages", "depreciation", "interest_received", "tax"];

describe("startingChoices", () => {
  const p = parsed(
    "Account,Dec 2026\nWages,5\nDepreciation,1\nBank interest received,2\nCorporation tax,3\nTrade debtors,4\n",
  );
  it("suggests only the lines this person can use here", () => {
    const mine = startingChoices(p, check, ["wages"]);
    expect(mine["wages"]?.line).toBe("wages");
    for (const key of ["depreciation", "bank interest received", "corporation tax"])
      expect(mine[key]).toBeNull();
    expect(mine["trade debtors"]?.line).toBe(LEFT_OUT);
    expect(startingChoices(p, check, ALL)["corporation tax"]?.line).toBe("tax");
  });
  it("names the line of each account somebody else can match", () => {
    expect(linesNotMine(p, ["wages"])).toEqual({
      depreciation: "depreciation",
      "bank interest received": "interest_received",
      "corporation tax": "tax",
    });
    expect(linesNotMine(p, ALL)).toEqual({});
  });
  it("a saved match stays, whoever made it", () => {
    const saved = {
      ...check,
      matches: [{ key: "depreciation", line: "depreciation" as const, area: "shared" as const }],
    };
    expect(startingChoices(p, saved, ["wages"])["depreciation"]?.line).toBe("depreciation");
  });
});

it("an account without a heading shows what its line makes of it", () => {
  const p = parsed("Account,Dec 2026\nRoom sales,500\nWages,200\nBank,20\n");
  const choices = { "room sales": matchOf("sales_rooms"), bank: matchOf(LEFT_OUT) };
  const { rows } = monthsOf(p, check, choices);
  expect(effectsOf(rows, choices)).toEqual({ "room sales": 50000, wages: -20000, bank: -2000 });
  expect(effectsOf(monthsOf(p, check, {}).rows, {})["room sales"]).toBe(-50000);
});

describe("what is left out is said", () => {
  const p = parsed(
    "Account,Dec 2026\nIncome\nSales,100\nExpenses\nBank charges,30\nPetty cash,20\nNet profit,50\n",
  );
  it("the accounts with their amounts, and how much profit is without them", () => {
    const [m] = monthsOf(p, check, { "petty cash": matchOf(LEFT_OUT), sales: null }).months;
    expect(m).toMatchObject({ difference: 0, leftOut: -2000, isLeftOut: true });
    expect(m.total - m.leftOut).toBe(7000);
    expect(monthsOf(p, check, {}).months[0]).toMatchObject({ leftOut: 0, isLeftOut: false });
  });
  it("two that make nothing together are still left out", () => {
    const both = parsed("Account,Dec 2026\nIncome\nBank current account,20\nVAT control,-20\n");
    const choices = { "bank current account": matchOf(LEFT_OUT), "vat control": matchOf(LEFT_OUT) };
    expect(monthsOf(both, check, choices).months[0]).toMatchObject({ leftOut: 0, isLeftOut: true });
  });
});

it("an amount cut at its comma shows in its months, though the sum looks like an amount", () => {
  const p = parsed("Account,Nov 2026,Dec 2026\nIncome\nSales,1,200\nRooms,5,\n");
  const { rows } = monthsOf(p, check, {});
  expect(monthEffects(rows, {}, p.months)).toEqual({
    sales: [
      { month: "2026-11-01", pence: 100 },
      { month: DEC, pence: 20000 },
    ],
    rooms: [
      { month: "2026-11-01", pence: 500 },
      { month: DEC, pence: 0 },
    ],
  });
});

it("a confirmation names its months in one way only", () => {
  expect(confirmation("abc", [DEC, "2026-11-01"])).toBe("abc:2026-11-01,2026-12-01");
});
