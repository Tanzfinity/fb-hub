import { describe, expect, it } from "vitest";
import {
  addCard,
  moveAmongShown,
  editableLayout,
  layoutDoc,
  moveCard,
  moveCardTo,
  toggleCard,
  toggleWide,
} from "./workspace-customise";
import { layoutFor, type ResolvedTemplate } from "./workspace-prefs-core";

const allowed = [{ key: "a" }, { key: "b" }, { key: "c" }, { key: "d" }];
const none: ResolvedTemplate = { doc: null, mandatoryKeys: [], source: null };

describe("editableLayout", () => {
  it("lists every allowed card, hidden ones marked, in the person's order", () => {
    const cards = editableLayout(allowed, none, { order: ["c", "a"], hidden: ["b"] });
    expect(cards.map((c) => `${c.key}${c.hidden ? "-" : ""}`)).toEqual(["c", "a", "b-", "d"]);
  });

  it("never lists a key the person is not allowed (a saved or template key outside allowed)", () => {
    const tpl: ResolvedTemplate = {
      doc: { order: ["labour", "b"], hidden: ["salary"] },
      mandatoryKeys: [],
      source: "organisation",
    };
    const cards = editableLayout(allowed, tpl, { order: ["secret", "a"], hidden: ["x"] });
    expect(cards.map((c) => c.key).sort()).toEqual(["a", "b", "c", "d"]);
  });

  it("uses the template when the person has no preference", () => {
    const tpl: ResolvedTemplate = {
      doc: { order: ["d"], hidden: ["a"] },
      mandatoryKeys: [],
      source: "role",
    };
    expect(editableLayout(allowed, tpl, null).map((c) => `${c.key}${c.hidden ? "-" : ""}`)).toEqual(
      ["d", "a-", "b", "c"],
    );
  });

  it("mandatory cards (page or template) are never hidden", () => {
    const tpl: ResolvedTemplate = { doc: null, mandatoryKeys: ["b"], source: "organisation" };
    const cards = editableLayout(allowed, tpl, { hidden: ["a", "b"] }, ["a"]);
    expect(cards.filter((c) => c.hidden)).toEqual([]);
    expect(cards.filter((c) => c.mandatory).map((c) => c.key)).toEqual(["a", "b"]);
  });
});

describe("editing", () => {
  const start = editableLayout(allowed, { ...none, mandatoryKeys: ["a"] }, null);

  it("moves a card up and down, and stops at the ends", () => {
    expect(moveCard(start, "b", -1).map((c) => c.key)).toEqual(["b", "a", "c", "d"]);
    expect(moveCard(start, "d", 1).map((c) => c.key)).toEqual(["a", "b", "c", "d"]);
    expect(moveCard(start, "a", -1)).toBe(start);
    expect(moveCard(start, "zzz", 1)).toBe(start);
  });

  it("hides and shows a card, but never a mandatory one", () => {
    const hidden = toggleCard(start, "c");
    expect(hidden.find((c) => c.key === "c")!.hidden).toBe(true);
    expect(toggleCard(hidden, "c").find((c) => c.key === "c")!.hidden).toBe(false);
    expect(toggleCard(start, "a").find((c) => c.key === "a")!.hidden).toBe(false);
  });

  it("saves a document that layoutFor turns back into the same visible list", () => {
    const edited = toggleCard(moveCard(start, "d", -1), "b");
    const doc = layoutDoc(edited);
    expect(doc).toEqual({ order: ["a", "b", "d", "c"], hidden: ["b"] });
    const shown = layoutFor(allowed, { ...none, mandatoryKeys: ["a"] }, doc);
    expect(shown.map((c) => c.key)).toEqual(["a", "d", "c"]);
  });
});

describe("drag and size", () => {
  const start = editableLayout(allowed, none, null);

  it("drops a dragged card in the place of the card it lands on", () => {
    expect(moveCardTo(start, "d", "b").map((c) => c.key)).toEqual(["a", "d", "b", "c"]);
    expect(moveCardTo(start, "a", "c").map((c) => c.key)).toEqual(["b", "c", "a", "d"]);
    expect(moveCardTo(start, "a", "a")).toBe(start);
    expect(moveCardTo(start, "zzz", "a")).toBe(start);
  });

  it("starts each card at its page's default size, and the person's saved sizes win", () => {
    const sized = editableLayout(allowed, none, null, [], { defaultWide: ["c"] });
    expect(sized.filter((c) => c.wide).map((c) => c.key)).toEqual(["c"]);
    const saved = editableLayout(allowed, none, { order: ["a"], wide: ["a", "b"] }, [], {
      defaultWide: ["c"],
    });
    expect(saved.filter((c) => c.wide).map((c) => c.key)).toEqual(["a", "b"]);
  });

  it("switches a card between half and full width and saves the full list of wide cards", () => {
    const sized = editableLayout(allowed, none, null, [], { defaultWide: ["c"] });
    const doc = layoutDoc(toggleWide(toggleWide(sized, "a"), "c"));
    expect(doc.wide).toEqual(["a"]);
  });

  it("moves a card past hidden cards to its next shown neighbour", () => {
    const withHidden = toggleCard(start, "b");
    expect(moveAmongShown(withHidden, "c", -1).map((c) => c.key)).toEqual(["c", "a", "b", "d"]);
    expect(moveAmongShown(withHidden, "a", 1).map((c) => c.key)).toEqual(["b", "c", "a", "d"]);
    expect(moveAmongShown(withHidden, "a", -1)).toBe(withHidden);
    expect(moveAmongShown(withHidden, "d", 1)).toBe(withHidden);
  });

  it("adds a hidden card back at the end of the shown cards", () => {
    const withHidden = toggleCard(start, "a");
    const added = addCard(withHidden, "a");
    expect(added.map((c) => c.key)).toEqual(["b", "c", "d", "a"]);
    expect(added.find((c) => c.key === "a")?.hidden).toBe(false);
  });

  it("saves no sizes for a page without them", () => {
    expect(layoutDoc(start)).not.toHaveProperty("wide");
  });
});
