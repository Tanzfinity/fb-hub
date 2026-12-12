import { describe, expect, it } from "vitest";
import { CLOSED, menuReducer } from "./header-menu-state";

describe("menuReducer (header dropdowns)", () => {
  it("Enter/Space/click on a button opens its dropdown", () => {
    expect(menuReducer(CLOSED, { type: "toggle", id: "people" })).toEqual({
      open: "people",
      returnFocusTo: null,
    });
  });

  it("only one dropdown is open at a time", () => {
    const s = menuReducer({ open: "people", returnFocusTo: null }, { type: "toggle", id: "fnb" });
    expect(s.open).toBe("fnb");
  });

  it("the same button closes it again", () => {
    expect(
      menuReducer({ open: "people", returnFocusTo: null }, { type: "toggle", id: "people" }),
    ).toEqual(CLOSED);
  });

  it("Esc closes it and focus returns to the button", () => {
    expect(menuReducer({ open: "people", returnFocusTo: null }, { type: "escape" })).toEqual({
      open: null,
      returnFocusTo: "people",
    });
  });

  it("Esc with nothing open does nothing", () => {
    expect(menuReducer(CLOSED, { type: "escape" })).toBe(CLOSED);
  });

  it("an outside click or following a link closes it without moving focus", () => {
    for (const type of ["outside", "navigated"] as const)
      expect(menuReducer({ open: "rooms", returnFocusTo: null }, { type })).toEqual(CLOSED);
  });
});
