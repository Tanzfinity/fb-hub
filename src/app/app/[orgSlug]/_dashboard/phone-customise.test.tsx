import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/core/workspace-prefs-actions", () => ({
  savePreference: async () => ({ status: "success" }),
  resetPreference: async () => ({ status: "success" }),
}));

const { PhoneCustomiseBody, movePhoneCard, togglePhoneCard } = await import("./phone-customise");

const LABELS = {
  open: "Customise",
  title: "Your phone cards",
  hint: "Choose up to {max} cards for your phone. Your desktop layout does not change.",
  full: "You have {max} cards. Switch one off to add another.",
  show: "Show {card}",
  moveUp: "Move {card} up",
  moveDown: "Move {card} down",
  save: "Save",
  saving: "Saving…",
  reset: "Use the default",
  close: "Close",
  failed: "This didn't save. Try again.",
};
const CARDS = [
  { key: "assistant", name: "Manager Assistant" },
  { key: "priorities", name: "Key Priorities" },
  { key: "plan", name: "Today's Plan" },
  { key: "health", name: "Operational Health" },
  { key: "calendar", name: "Calendar" },
  { key: "food_safety", name: "Food safety" },
];

describe("togglePhoneCard", () => {
  it("adds a card at the end and removes it again", () => {
    expect(togglePhoneCard(["plan"], "health", 5)).toEqual(["plan", "health"]);
    expect(togglePhoneCard(["plan", "health"], "plan", 5)).toEqual(["health"]);
  });

  it("does not add a sixth card", () => {
    const five = ["a", "b", "c", "d", "e"];
    expect(togglePhoneCard(five, "f", 5)).toEqual(five);
    expect(togglePhoneCard(five, "c", 5)).toEqual(["a", "b", "d", "e"]);
  });
});

describe("movePhoneCard", () => {
  it("moves a card up or down one place, and not past the ends", () => {
    expect(movePhoneCard(["a", "b", "c"], "b", -1)).toEqual(["b", "a", "c"]);
    expect(movePhoneCard(["a", "b", "c"], "b", 1)).toEqual(["a", "c", "b"]);
    expect(movePhoneCard(["a", "b", "c"], "a", -1)).toEqual(["a", "b", "c"]);
    expect(movePhoneCard(["a", "b", "c"], "c", 1)).toEqual(["a", "b", "c"]);
  });
});

const body = (selected: string[]) =>
  renderToStaticMarkup(
    <PhoneCustomiseBody
      titleId="t"
      cards={CARDS}
      selected={selected}
      max={5}
      labels={LABELS}
      pending={false}
      error={false}
      onChange={() => {}}
      onSave={() => {}}
      onReset={() => {}}
      onClose={() => {}}
    />,
  );

describe("PhoneCustomiseBody", () => {
  it("lists the chosen cards first, in order, then the others, each with a switch", () => {
    const markup = body(["plan", "assistant"]);
    const names = [...markup.matchAll(/data-phone-card="([a-z_]+)"/g)].map((m) => m[1]);
    expect(names).toEqual(["plan", "assistant", "priorities", "health", "calendar", "food_safety"]);
    expect(markup.match(/role="switch"/g)).toHaveLength(6);
    expect(markup).toMatch(
      /aria-label="Show Today&#x27;s Plan"[^>]*aria-checked="true"|aria-checked="true"[^>]*aria-label="Show Today&#x27;s Plan"/,
    );
  });

  it("says how many cards fit and offers to move chosen cards", () => {
    const markup = body(["plan", "assistant"]);
    expect(markup).toContain("Choose up to 5 cards for your phone.");
    expect(markup).toContain('aria-label="Move Manager Assistant up"');
    expect(markup).not.toContain('aria-label="Move Calendar up"');
  });

  it("when 5 are on, says so and switches off the rest", () => {
    const markup = body(["assistant", "priorities", "plan", "health", "calendar"]);
    expect(markup).toContain("You have 5 cards. Switch one off to add another.");
    const food = markup.match(/<button[^>]*aria-label="Show Food safety"[^>]*>/)?.[0] ?? "";
    expect(food).toContain("disabled");
  });

  it("has Save, Use the default and Close, each at least 44 px", () => {
    const markup = body(["plan"]);
    for (const name of ["Save", "Use the default"])
      expect(markup).toMatch(
        new RegExp(`<button[^>]*class="[^"]*(min-h-11|h-11)[^"]*"[^>]*>${name}<`),
      );
    expect(markup).toContain('aria-label="Close"');
  });
});
