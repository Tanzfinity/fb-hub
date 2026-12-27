import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { besideWords, lifeWords } from "./capex-words";
import type { Say } from "./pl-words";
import type { PurchaseRow } from "./purchases";

const t = createTranslator({
  locale: "en-GB",
  messages,
  namespace: "finance",
}) as unknown as Say;
const row = (budget_pence: number | null, expected_pence: number): PurchaseRow => ({
  id: "a",
  stage: "ordered",
  cost_pence: 0,
  budget_pence,
  more_pence: null,
  billed_pence: 0,
  expected_pence,
  paid_pence: 0,
  earlier: false,
});

describe("words of the CAPEX screens", () => {
  it.each([
    [120, "10 years"],
    [12, "1 year"],
    [30, "2 years and 6 months"],
    [1, "1 month"],
  ])("%s months is %s", (n, words) => expect(lifeWords(t, n)).toBe(words));
  it.each([
    [2_400_000, 2_365_000, "£350 under", "good"],
    [1_400_000, 1_450_000, "£500 over", "bad"],
    [1_400_000, 1_400_000, "On budget", "quiet"],
    [null, 90_000, "£900 extra", "bad"],
  ])("a budget of %s and a cost of %s: %s", (budget, cost, words, tone) =>
    expect(besideWords(t, row(budget, cost))).toEqual({ words, tone }),
  );
});
