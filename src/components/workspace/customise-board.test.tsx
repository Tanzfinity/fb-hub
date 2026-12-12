import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/core/workspace-prefs-actions", () => ({
  savePreference: vi.fn(),
  resetPreference: vi.fn(),
}));

const { CustomiseBoard, CardRows } = await import("./customise-board");

const labels = {
  open: "Customise",
  title: "Customise this page",
  intro: "Move cards",
  save: "Save layout",
  cancel: "Cancel",
  reset: "Use the default layout",
  alwaysShown: "Always shown",
  hiddenBadge: "Hidden",
  moveUp: "Move {card} up",
  moveDown: "Move {card} down",
  hide: "Hide {card}",
  show: "Show {card}",
  saved: "Layout saved.",
  failed: "Failed",
};

describe("CustomiseBoard (closed)", () => {
  const html = (placement?: "top" | "bottom", openClassName?: string) =>
    renderToStaticMarkup(
      <CustomiseBoard
        orgSlug="x"
        surface="dashboard"
        cards={[{ key: "a", hidden: false, mandatory: false }]}
        names={{ a: "Card A" }}
        labels={labels}
        placement={placement}
        openClassName={openClassName}
      >
        <p>THE CARDS</p>
      </CustomiseBoard>,
    );

  it("shows the cards and a Customise button with a 44 px phone target", () => {
    const out = html();
    expect(out).toContain("THE CARDS");
    expect(out).toContain("Customise");
    expect(out).toContain("h-11");
    // The editor is not drawn until it is opened.
    expect(out).not.toContain("Save layout");
  });

  it("puts the button after the cards when asked (the manager overview)", () => {
    const out = html("bottom");
    expect(out.indexOf("THE CARDS")).toBeLessThan(out.indexOf("Customise"));
    expect(html("top").indexOf("Customise")).toBeLessThan(html("top").indexOf("THE CARDS"));
  });

  it("can hide its button on phones (the Overview has its own phone Customise)", () => {
    expect(html("bottom", "max-md:hidden")).toMatch(/<div class="[^"]*max-md:hidden[^"]*"><button/);
    expect(html("bottom")).not.toContain("max-md:hidden");
  });

  it("has a polite status region for the saved message", () => {
    expect(html()).toContain('role="status"');
  });
});

describe("CardRows (the open editor's list)", () => {
  const sizeLabels = {
    ...labels,
    sizes: {
      dragHint: "Drag {card} to move it",
      wide: "Full width",
      half: "Half width",
      makeWide: "Make {card} full width",
      makeHalf: "Make {card} half width",
      addTitle: "Add widgets",
      addIntro: "Hidden widgets",
      add: "Add {card}",
      addEmpty: "Every widget is on your dashboard.",
    },
  };
  const cards = [
    { key: "a", hidden: false, mandatory: true, wide: true },
    { key: "b", hidden: false, mandatory: false, wide: false },
    { key: "c", hidden: true, mandatory: false, wide: false },
  ];
  const names = { a: "Card A", b: "Card B", c: "Card C" };
  const draw = (sizes: boolean) =>
    renderToStaticMarkup(
      <CardRows
        cards={cards}
        names={names}
        labels={sizes ? sizeLabels : labels}
        sizes={sizes ? { fixed: [] } : undefined}
        pending={false}
        onChange={() => {}}
      />,
    );

  it("with sizes: shown cards can be dragged and resized, hidden ones wait under Add widgets", () => {
    const out = draw(true);
    expect(out.match(/draggable="true"/g)).toHaveLength(2);
    expect(out).toContain("Make Card A half width");
    expect(out).toContain("Make Card B full width");
    const add = out.indexOf("Add widgets");
    expect(add).toBeGreaterThan(-1);
    expect(out.indexOf("Card C")).toBeGreaterThan(add);
    expect(out).toContain("Add Card C");
    // A mandatory card can never be hidden.
    expect(out).not.toContain("Hide Card A");
    expect(out).toContain("Hide Card B");
  });

  it("with sizes and nothing hidden, says every widget is shown", () => {
    const out = renderToStaticMarkup(
      <CardRows
        cards={cards.slice(0, 2)}
        names={names}
        labels={sizeLabels}
        sizes={{ fixed: ["a"] }}
        pending={false}
        onChange={() => {}}
      />,
    );
    expect(out).toContain("Every widget is on your dashboard.");
    // A fixed-size card has no width button.
    expect(out).not.toContain("Make Card A half width");
  });

  it("without sizes: no dragging, and hidden cards stay in the list with Show", () => {
    const out = draw(false);
    expect(out).not.toContain("draggable");
    expect(out).toContain("Show Card C");
    expect(out).not.toContain("Add widgets");
  });
});
