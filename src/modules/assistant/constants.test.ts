import { describe, expect, it } from "vitest";
import {
  linkedQuestion,
  clip,
  detectTopics,
  isAllergenSafetyQuestion,
  isCopilotAllergenQuestion,
  pickExcerpt,
  plainLine,
} from "./constants";

describe("isAllergenSafetyQuestion", () => {
  it("stops questions about whether food is safe or suitable for an allergy", () => {
    expect(isAllergenSafetyQuestion("Is the risotto safe for a nut allergy?")).toBe(true);
    expect(isAllergenSafetyQuestion("Does the cheesecake contain gluten?")).toBe(true);
    expect(isAllergenSafetyQuestion("Can a coeliac eat the fish and chips?")).toBe(true);
  });
  it("allows questions about the allergen procedure itself", () => {
    expect(isAllergenSafetyQuestion("How do I record an allergy on an order?")).toBe(false);
    expect(isAllergenSafetyQuestion("What is the allergen procedure?")).toBe(false);
  });
  it("still stops procedure questions that ask about safety", () => {
    expect(
      isAllergenSafetyQuestion("What is the procedure to check a dish is safe for allergies?"),
    ).toBe(true);
  });
  it("ignores questions without allergen words", () => {
    expect(isAllergenSafetyQuestion("How do I close the bar?")).toBe(false);
  });
});

describe("isCopilotAllergenQuestion", () => {
  it("lets stock questions about allergen ingredients through", () => {
    expect(isCopilotAllergenQuestion("Are we low on milk?")).toBe(false);
  });
  it("stops allergy and safety questions", () => {
    expect(isCopilotAllergenQuestion("Which dishes are gluten-free tonight?")).toBe(true);
    expect(isCopilotAllergenQuestion("Is the menu suitable for a peanut allergy?")).toBe(true);
  });
});

describe("detectTopics", () => {
  it("finds the topics a question names", () => {
    expect(detectTopics("Any events this week and what stock is low?")).toEqual([
      "events",
      "stock",
    ]);
    expect(detectTopics("Who's on the rota today?")).toContain("shifts");
  });
  it("falls back to the attention summary", () => {
    expect(detectTopics("Hello")).toEqual(["attention"]);
  });
});

describe("pickExcerpt", () => {
  const body =
    "# Opening\n1. Unlock the door\n2. Lights on\n\n# Closing\n- **Cash up** the till\n- Lock the door";
  it("picks the section that matches the question", () => {
    expect(pickExcerpt(body, "How do I cash up when closing?")).toEqual({
      heading: "Closing",
      steps: ["Cash up the till", "Lock the door"],
    });
  });
  it("uses the first section when nothing matches", () => {
    expect(pickExcerpt(body, "zebra").heading).toBe("Opening");
  });
  it("copes with an empty SOP", () => {
    expect(pickExcerpt("", "anything")).toEqual({ heading: null, steps: [] });
  });
});

describe("plainLine and clip", () => {
  it("removes Markdown markers", () => {
    expect(plainLine("  - **Bold** `code`")).toBe("Bold code");
  });
  it("clips without breaking a word", () => {
    expect(clip("The quick brown fox jumps", 12)).toBe("The quick…");
    expect(clip("short", 12)).toBe("short");
  });
});

describe("linkedQuestion", () => {
  it("takes a question from a link, trimmed and cut to the maximum length", () => {
    expect(linkedQuestion("  Who is on shift?  ")).toBe("Who is on shift?");
    expect(linkedQuestion("a".repeat(600))).toHaveLength(500);
  });

  it("ignores a missing, empty or repeated parameter", () => {
    expect(linkedQuestion(undefined)).toBeUndefined();
    expect(linkedQuestion("   ")).toBeUndefined();
    expect(linkedQuestion(["one", "two"])).toBeUndefined();
  });
});
