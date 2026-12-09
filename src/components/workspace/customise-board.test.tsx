import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/core/workspace-prefs-actions", () => ({
  savePreference: vi.fn(),
  resetPreference: vi.fn(),
}));

const { CustomiseBoard } = await import("./customise-board");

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
  const html = (placement?: "top" | "bottom") =>
    renderToStaticMarkup(
      <CustomiseBoard
        orgSlug="x"
        surface="dashboard"
        cards={[{ key: "a", hidden: false, mandatory: false }]}
        names={{ a: "Card A" }}
        labels={labels}
        placement={placement}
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

  it("has a polite status region for the saved message", () => {
    expect(html()).toContain('role="status"');
  });
});
