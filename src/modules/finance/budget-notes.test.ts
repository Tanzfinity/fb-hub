import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import type { Budget } from "./budget";
import { noteWords, planWords } from "./budget-notes";
import type { Say } from "./pl-words";

const t = createTranslator({
  locale: "en-GB",
  messages,
  namespace: "finance",
}) as unknown as Say;
const months = Array.from({ length: 12 }, (_, i) => `2027-${String(i + 1).padStart(2, "0")}-01`);
const words = (over: Partial<Budget>) =>
  noteWords(t, { id: "a", year_start: "2027-01-01", lines: [], notes: {}, used: null, ...over });

describe("what starting a budget did, in words", () => {
  it("says nothing when there is nothing to say", () => {
    expect(words({})).toEqual([]);
    expect(words({ notes: undefined, used: undefined })).toEqual([]);
  });
  it("names the months that came from an earlier year, a run of them as one", () => {
    const older = (list: number[]) => ({
      older: list.map((m) => ({ month: months[m], from: `2025${months[m].slice(4)}` })),
    });
    expect(words({ notes: older([11]) })).toEqual([
      "December 2027 comes from December 2025, because the year before hadn't ended yet.",
    ]);
    expect(words({ notes: older([1, 9, 10, 11]) })).toEqual([
      "February 2027 comes from February 2025, because the year before hadn't ended yet.",
      "October 2027 to December 2027 come from October 2025 to December 2025, because the year before hadn't ended yet.",
    ]);
  });
  it("says from which month a rise of the budget it was copied from is in the amounts", () => {
    expect(words({ notes: { rises: [{ rise: "pay_rise", from: "2026-04-01" }] } })).toEqual([
      "The pay rise of April 2026 is already in the amounts of every month.",
    ]);
    expect(words({ notes: { later: [{ rise: "energy_rise", from: "2028-02-01" }] } })).toEqual([
      "The energy price rise of February 2028 comes after this year, so it isn't in these amounts. A copy for a later year has it.",
    ]);
  });
  it("names what was left out", () => {
    expect(words({ notes: { left_out: ["insurance", "tax"] } })).toEqual([
      "Not copied, because only the whole business has it: Insurance, Company tax.",
    ]);
  });
  it("asks for the business's own part only, and shows what the properties have", () => {
    const year = (area: string, line: string, pence: number | null, status = "ok") =>
      months.map((month) => ({ area, line, month, amount_pence: pence, status }));
    const lines = [
      ...year("rooms", "laundry", 150_000),
      ...year("food_drink", "laundry", 50_000),
      ...year("business", "laundry", null, "missing"),
      ...year("business", "insurance", null, "missing"),
      ...year("rooms", "wages", null, "hidden"),
      ...year("business", "wages", null, "missing"),
      ...year("business", "it", 100),
    ] as Budget["lines"];
    const to_fill = ["wages", "laundry", "it", "insurance"];
    expect(words({ notes: { to_fill }, lines })).toEqual([
      "The business pays some costs itself. Fill in only what the business pays, on the lines called The business itself. What the properties budgeted is in this budget already:",
      "Wages: what the properties have is hidden from you.",
      "Laundry and linen: the properties have £24,000.00 for the year.",
      "Insurance: the properties have nothing.",
    ]);
  });
  it("says which months an approved budget is used for when another one covers some of them", () => {
    const used = months.map((month, i) =>
      i < 3
        ? { month, id: "a", name: "Budget 2027", version: 1 }
        : { month, id: "b", name: "From April", version: 2 },
    );
    expect(words({ used })).toEqual([
      "Another approved budget covers some of the same months. For each month, the one approved last is used.",
      "January 2027 to March 2027: this budget.",
      "April 2027 to December 2027: From April, version 2.",
    ]);
  });
});

describe("where the budget of a profit and loss comes from", () => {
  it("names one, or every one", () => {
    const one = { name: "Budget 2027", version: 1 };
    expect(planWords(t, [one])).toBe(
      "The budget is Budget 2027, version 1. The difference is the amount less the budget.",
    );
    expect(planWords(t, [one, { name: "From April", version: 2 }])).toBe(
      "The budget comes from Budget 2027, version 1, and From April, version 2. The difference is the amount less the budget.",
    );
  });
});
