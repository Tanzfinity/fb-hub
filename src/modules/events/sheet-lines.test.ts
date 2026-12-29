import { describe, expect, it } from "vitest";
import {
  draftsToPayload,
  editorView,
  isLineLocked,
  linesToDrafts,
  move,
  nextLineKey,
  seenLines,
  toPence,
  toWhole,
  type LineDraft,
} from "./sheet-lines";

const draft = (over: Partial<LineDraft> = {}): LineDraft => ({
  key: 1,
  section: "food",
  at_time: "",
  description: "Canapés",
  quantity: "",
  price: "",
  notes: "",
  ...over,
});

describe("toPence / toWhole", () => {
  it("parses pounds to pence", () => {
    expect(toPence("12.5")).toBe(1250);
    expect(toPence("£1,250")).toBe(125000);
    expect(toPence("")).toBeNull();
    expect(toPence("12.345")).toBeNaN();
  });
  it("parses whole numbers", () => {
    expect(toWhole("40")).toBe(40);
    expect(toWhole(" ")).toBeNull();
    expect(toWhole("4.5")).toBeNaN();
  });
});

describe("move", () => {
  it("swaps neighbours and ignores moves off the ends", () => {
    expect(move([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
    const list = [1, 2, 3];
    expect(move(list, 0, -1)).toBe(list);
    expect(move(list, 2, 1)).toBe(list);
  });
});

describe("draftsToPayload", () => {
  it("for writers, a priced line with its description cleared is a problem, not a removal", () => {
    const drafts = [
      draft({ key: 1, id: "a", priced: true, description: "  " }),
      draft({ key: 2, id: "b", description: "" }),
    ];
    expect(draftsToPayload(drafts, { lockPriced: true }).problems).toEqual([
      { code: "pricedDescription", line: "1" },
    ]);
    // Managers may remove it (and an unpriced line is simply dropped).
    expect(draftsToPayload(drafts).problems).toEqual([]);
    expect(draftsToPayload(drafts, { lockPriced: false }).lines).toEqual([]);
  });

  it("drops lines without a description and converts values", () => {
    const { lines, problems } = draftsToPayload([
      draft({ quantity: "40", price: "3.5", at_time: "18:00", notes: " x " }),
      draft({ key: 2, description: "  " }),
    ]);
    expect(problems).toEqual([]);
    expect(lines).toEqual([
      {
        section: "food",
        at_time: "18:00",
        description: "Canapés",
        quantity: 40,
        unit_price_pence: 350,
        notes: "x",
      },
    ]);
  });
  it("sends the id of a saved line so the database keeps it and its price", () => {
    const { lines } = draftsToPayload([
      draft({ id: "7d9e5f40-1b2c-4d3e-8f90-a1b2c3d4e5f6", quantity: "2" }),
      draft({ key: 2, description: "New" }),
    ]);
    expect(lines[0]).toMatchObject({ id: "7d9e5f40-1b2c-4d3e-8f90-a1b2c3d4e5f6", quantity: 2 });
    expect("id" in lines[1]).toBe(false);
  });
  it("a writer's draft of a priced line has no price to send and is locked", () => {
    const drafts = linesToDrafts([
      {
        id: "7d9e5f40-1b2c-4d3e-8f90-a1b2c3d4e5f6",
        priced: true,
        section: "food",
        at_time: null,
        description: "Canapés",
        quantity: 40,
        unit_price_pence: null,
        notes: null,
      },
    ]);
    expect(drafts[0].price).toBe("");
    // The component disables the quantity input and the delete button from this helper.
    expect(isLineLocked(drafts[0], true)).toBe(true);
    expect(isLineLocked(drafts[0], false)).toBe(false);
    const { lines } = draftsToPayload(drafts);
    expect(lines[0].id).toBe("7d9e5f40-1b2c-4d3e-8f90-a1b2c3d4e5f6");
    expect(lines[0].quantity).toBe(40);
  });
  it("reports invalid quantities and prices", () => {
    const { problems } = draftsToPayload([draft({ quantity: "a", price: "b" })]);
    expect(problems).toEqual([
      { code: "quantity", line: "Canapés" },
      { code: "price", line: "Canapés" },
    ]);
  });
});

describe("lock and keys", () => {
  it("locks only priced lines, and only when asked", () => {
    expect(isLineLocked({ priced: true }, true)).toBe(true);
    expect(isLineLocked({ priced: true }, false)).toBe(false);
    expect(isLineLocked({}, true)).toBe(false);
  });
  it("round-trips saved lines and numbers new keys after the largest", () => {
    const drafts = linesToDrafts([
      {
        id: "a",
        priced: true,
        section: "drinks",
        at_time: null,
        description: "Wine",
        quantity: 2,
        unit_price_pence: 1250,
        notes: null,
      },
    ]);
    expect(drafts[0]).toMatchObject({ key: 1, id: "a", price: "12.50", quantity: "2" });
    expect(nextLineKey(drafts)).toBe(2);
    expect(nextLineKey([])).toBe(1);
  });
});

describe("seenLines", () => {
  it("says what each saved line showed, for the save to be compared with", () => {
    const line = { id: "a", section: "food" as const, at_time: "19:00", description: "Pudding" };
    expect(
      JSON.parse(seenLines([{ ...line, quantity: 2, unit_price_pence: 950, notes: "No nuts" }])),
    ).toEqual({ a: ["food", "19:00", "Pudding", 2, "No nuts", 950] });
  });
});

describe("editorView", () => {
  it("never shows the editor when the lines failed to load", () => {
    expect(editorView({ loadFailed: true, closed: false })).toBe("error");
    expect(editorView({ loadFailed: true, closed: true })).toBe("error");
  });
  it("shows the closed note or the editor otherwise", () => {
    expect(editorView({ loadFailed: false, closed: true })).toBe("closed");
    expect(editorView({ loadFailed: false, closed: false })).toBe("editor");
  });
});
