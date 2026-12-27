import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { amountWords, howShare, rowName, rowNotes, shareWords, type Say } from "./pl-words";
import { WORDS, type Cell, type PlRow } from "./profit-loss";
import { HIDDEN_REASONS } from "./statement";

const t = createTranslator({
  locale: "en-GB",
  messages,
  namespace: "finance",
}) as unknown as Say;
const cell = (over: Partial<Cell> = {}): Cell => ({
  pence: 123_456,
  word: "ok",
  marginBp: 2_010,
  margin: "known",
  reasons: [],
  missing: [],
  months: [],
  unentered: [],
  unenteredIn: [],
  unknown: [],
  ...over,
});
const none = { pence: null, marginBp: null } as const;
const profit = (c: Cell): PlRow => ({ key: "ebitda", kind: "profit", cell: c });

describe("the words of the profit and loss", () => {
  it("shows amounts and shares, below zero too", () => {
    expect([amountWords(t, cell()), shareWords(t, cell())]).toEqual(["£1,234.56", "20.1%"]);
    const loss = cell({ pence: -500, marginBp: -1_250 });
    expect([amountWords(t, loss), shareWords(t, loss)]).toEqual(["-£5.00", "-12.5%"]);
    expect(shareWords(t, cell({ marginBp: -0 }))).toBe("0.0%");
  });

  it("no state without an amount is empty, a dash or £0", () => {
    for (const word of WORDS.filter((w) => w !== "ok" && w !== "estimate"))
      for (const margin of ["no_sales", "unknown", "hidden"] as const) {
        const c = cell({ ...none, word, margin });
        for (const said of [amountWords(t, c), shareWords(t, c)])
          expect(said).toMatch(/[a-z]{3}|n\/a/i);
        expect(amountWords(t, c)).not.toContain("£");
      }
  });

  it("gives every reason for hidden pay in words, on the line", () => {
    for (const reason of HIDDEN_REASONS) {
      const c = cell({ ...none, word: "hidden", margin: "hidden", reasons: [reason] });
      expect(rowNotes(t, { key: "pay", kind: "line", cell: c })).toEqual([
        messages.finance.hidden[reason],
      ]);
    }
  });

  it("a profit says shortly why it is hidden or what it lacks", () => {
    const hidden = cell({ ...none, word: "hidden", margin: "hidden", reasons: ["few_people"] });
    expect(rowNotes(t, profit(hidden))).toEqual([messages.finance.pl.meta.holdsPay]);
    const open = cell({ ...none, word: "incomplete", margin: "unknown", missing: ["rent", "tax"] });
    expect(rowNotes(t, profit(open))).toEqual(["Missing: Rent, Company tax."]);
  });

  it("names the months of a gap when there is more than one month", () => {
    const c = cell({ ...none, word: "missing", margin: "unknown", months: ["2026-10-01"] });
    const row: PlRow = { key: "rent", kind: "line", cell: c };
    expect(rowNotes(t, row)).toEqual(["No amount has been entered."]);
    expect(rowNotes(t, row, true)).toEqual(["No amount has been entered.", "In October 2026."]);
  });

  it("explains the margin with its own numbers, and nothing for a hidden one", () => {
    const sales = cell({ pence: 21_000_000 });
    const at = (c: Partial<Cell>) => howShare(t, profit(cell(c)), sales);
    expect(at({ pence: 4_200_000, marginBp: 2_000 })).toBe(
      "EBITDA margin: £42,000.00 ÷ £210,000.00 sales × 100 = 20.0%.",
    );
    expect(at({ ...none, margin: "no_sales" })).toContain("There are no sales");
    expect(at({ ...none, word: "hidden", margin: "hidden" })).not.toMatch(/\d/);
  });

  it("names a line, a part and a figure by their own words", () => {
    expect(rowName(t, { key: "tax", kind: "line", cell: cell() })).toBe("Company tax");
    expect(rowName(t, { key: "pay", kind: "line", cell: cell() })).toBe("Wages and employer costs");
    expect(rowName(t, { key: "food_drink", kind: "profit", cell: cell() })).toBe("Food and drink");
    expect(rowName(t, profit(cell()))).toBe("EBITDA");
  });
});
