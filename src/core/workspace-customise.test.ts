import { describe, expect, it } from "vitest";
import { editableLayout, layoutDoc, moveCard, toggleCard } from "./workspace-customise";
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
