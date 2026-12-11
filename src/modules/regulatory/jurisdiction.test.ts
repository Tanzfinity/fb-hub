import { describe, expect, it } from "vitest";
import { itemAppliesTo, suggestNation } from "./jurisdiction";

describe("suggestNation", () => {
  it("suggests Scotland for an Edinburgh postcode", () => {
    expect(suggestNation("EH1 1AA")).toBe("scotland");
  });
  it("makes no suggestion in a Welsh border area", () => {
    expect(suggestNation("SY1 1AA")).toBeNull();
  });
  it("makes no suggestion for an empty postcode", () => {
    expect(suggestNation("")).toBeNull();
  });
});

describe("itemAppliesTo", () => {
  it("does not match a Scotland-only item for an English property", () => {
    expect(itemAppliesTo(["scotland"], ["england"])).toBe("no_match");
  });
  it("is unknown when a property has no nation set", () => {
    expect(itemAppliesTo(["scotland"], ["england", null])).toBe("unknown");
  });
  it("matches when a property is in one of the item's nations", () => {
    expect(itemAppliesTo(["england", "wales"], ["wales"])).toBe("match");
  });
  it("is unknown when the business has no properties", () => {
    expect(itemAppliesTo(["england"], [])).toBe("unknown");
  });
  it("is unknown when the item's nations are not known yet", () => {
    expect(itemAppliesTo([], ["england"])).toBe("unknown");
  });
});
