import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PinsEditor } from "./pins-editor";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/core/workspace-prefs-actions", () => ({
  savePreference: vi.fn(),
  resetPreference: vi.fn(),
}));

const LABELS = {
  open: "Customise pins",
  title: "Your pinned pages",
  hint: "Choose up to {max} pages to pin beside the logo.",
  full: "You have {max} pins. Unpin one to add another.",
  show: "Pin {card}",
  moveUp: "Move {card} up",
  moveDown: "Move {card} down",
  save: "Save",
  saving: "Saving…",
  reset: "Use the default",
  close: "Close",
  failed: "This didn't save. Try again.",
};

describe("PinsEditor (Phase A1, 17/12/2026)", () => {
  it("is a button that opens a dialog, named in words", () => {
    const html = renderToStaticMarkup(
      <PinsEditor
        orgSlug="x"
        pages={[
          { key: "overview", name: "Overview" },
          { key: "rota", name: "Rota" },
        ]}
        selected={["overview"]}
        labels={LABELS}
      />,
    );
    expect(html).toMatch(/<button[^>]*aria-haspopup="dialog"[^>]*>/);
    expect(html).toMatch(/<button[^>]*>Customise pins<\/button>/);
    expect(html).toMatch(/<dialog[^>]*aria-labelledby=/);
  });
});
