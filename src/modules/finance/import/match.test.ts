import { describe, expect, it } from "vitest";
import { effectOf, LEFT_OUT, matchOf, suggest } from "./match";

describe("suggest", () => {
  it.each([
    ["Room sales", null, "sales_rooms", "rooms"],
    ["Accommodation", "Turnover", "sales_rooms", "rooms"],
    ["Bar sales", null, "sales_food_drink", "food_drink"],
    ["Food purchases", "Cost of sales", "stock_food", "food_drink"],
    ["Wine and beer", "Cost of sales", "stock_drink", "food_drink"],
    ["Gross wages", null, "wages", "shared"],
    ["Directors' salaries", null, "wages", "shared"],
    ["Employer's NI", null, "employer_costs", "shared"],
    ["Pension costs", null, "employer_costs", "shared"],
    ["Agency staff", null, "agency", "shared"],
    ["Booking.com commission", null, "commissions", "rooms"],
    ["Light, heat and power", null, "energy", "shared"],
    ["Business rates", null, "business_rates", "shared"],
    ["Rent", null, "rent", "shared"],
    ["Depreciation of equipment", null, "depreciation", "shared"],
    ["Bank interest received", null, "interest_received", "shared"],
    ["Profit on disposal of fixed assets", "Other income", "asset_sales", "shared"],
    ["Loss on sale of equipment", "Overheads", "asset_sales", "shared"],
    ["Loan interest", null, "interest_paid", "shared"],
    ["Corporation tax", null, "tax", "shared"],
    ["Trade debtors", null, LEFT_OUT, "shared"],
    ["VAT control", null, LEFT_OUT, "shared"],
  ])("%s", (name, group, line, area) => {
    expect(suggest({ name, heading: group })).toEqual({ line, area });
  });
  it.each(["Sundries", "Account 7", "Current account transfers", "Staff room refurbishment"])(
    "says nothing about %s",
    (name) => expect(suggest({ name, heading: null })).toBeNull(),
  );
  it.each([
    ["Bank charges", "Bank Charges and Interest", null],
    ["Staff wages", "Bank Holiday Pay", "wages"],
    ["Cash shortages", "Cash Differences", null],
    ["Insurance", "Balance sheet items", "insurance"],
    ["Bank account fees", null, null],
    ["Bad debtors written off", "Expenses", null],
    ["Petty cash expenses", null, null],
  ])("%s under %s is never left out by a suggestion", (name, heading, line) =>
    expect(suggest({ name, heading })?.line ?? null).toBe(line),
  );
  it.each([
    "Bank current account",
    "Current account",
    "Business bank account",
    "Petty cash",
    "Cash at bank",
    "VAT control account",
    "VAT liability",
    "Trade debtors",
    "Trade creditors control",
    "Debtors control account",
    "PAYE control",
    "Accumulated depreciation",
    "Retained earnings",
  ])("%s is money held or owed, wherever it stands", (name) =>
    expect(suggest({ name, heading: null })?.line).toBe(LEFT_OUT),
  );
  it("a cost section never gives a sales line", () => {
    expect(suggest({ name: "Room sales", heading: "Cost of sales" })).toBeNull();
  });
});

describe("effectOf", () => {
  it("only an assumed sign follows the line", () => {
    expect(effectOf(-500, true, "sales_other")).toBe(500);
    expect(effectOf(-500, true, "rent")).toBe(-500);
    expect(effectOf(-500, false, "sales_other")).toBe(-500);
    expect(effectOf(-500, true, null)).toBe(-500);
  });
  it("what is left out counts for nothing", () => {
    expect(effectOf(-500, false, LEFT_OUT)).toBe(0);
  });
});

it("matchOf fills in the only part of the business a line can have", () => {
  expect(matchOf("sales_spa")).toEqual({ line: "sales_spa", area: "spa" });
  expect(matchOf("rent")).toEqual({ line: "rent", area: "shared" });
  expect(matchOf("wages", "rooms")).toEqual({ line: "wages", area: "rooms" });
});
