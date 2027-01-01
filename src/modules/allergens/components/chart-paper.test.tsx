import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { ALLERGEN_KEYS } from "../constants";

vi.mock("server-only", () => ({}));

import { ChartPaper, PAPER_PARTS } from "./chart-paper";

const dish = {
  id: "d1",
  name: "Mussels",
  category: "Starters",
  versionNo: 3,
  approvedAt: "2027-01-01T10:00:00Z",
  approvedByName: "Jack Fraser",
  needsReview: true,
  allergens: ALLERGEN_KEYS.map((key) => ({
    key,
    status: "contains" as const,
    kinds: key === "gluten" ? ["rye", "wheat"] : [],
    sources: [],
  })),
};
const html = renderToStaticMarkup(
  <NextIntlClientProvider locale="en-GB" messages={messages}>
    <ChartPaper rows={[dish]} note="A dash means not recorded." />
  </NextIntlClientProvider>,
);

describe("the allergen chart on paper", () => {
  it("has each of the 14 allergens in exactly one part", () => {
    expect(PAPER_PARTS.flat()).toEqual([...ALLERGEN_KEYS]);
    for (const name of Object.values(messages.allergens.columnNames))
      expect(html.split(`>${name}</th>`)).toHaveLength(2);
    expect(html.match(/<td[^>]*>Contains/g)).toHaveLength(14);
  });

  it("repeats the dish, and says in the head of each table which part it is", () => {
    expect(html.match(/>Mussels</g)).toHaveLength(2);
    expect(html.match(/Starters · version 3, 01\/01\/2027 · Needs review/g)).toHaveLength(2);
    const heads = html.match(/<thead>.*?<\/thead>/g)!;
    expect(heads[0]).toContain(
      "Part 1 of 2: 7 of the 14 allergens, Celery to Milk. The other 7 are in part 2.",
    );
    expect(heads[1]).toContain(
      "Part 2 of 2: 7 of the 14 allergens, Molluscs to Tree nuts. The other 7 are in part 1.",
    );
    expect(html).toContain("Contains (rye, wheat)");
    expect(html).toContain("A dash means not recorded.");
  });

  it("is for paper only", () => {
    expect(html).toMatch(/^<div class="hidden [^"]*print:flex"/);
  });
});
