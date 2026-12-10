import { describe, expect, it } from "vitest";
import { suggestNation } from "./nation";

describe("suggestNation", () => {
  it("suggests the nation from the postcode area", () => {
    expect(suggestNation("EH1 1AA")).toBe("scotland");
    expect(suggestNation("G1 1AA")).toBe("scotland");
    expect(suggestNation("ze1 0aa")).toBe("scotland");
    expect(suggestNation("BT1 1AA")).toBe("northern_ireland");
    expect(suggestNation("CF10 1AA")).toBe("wales");
    expect(suggestNation("LL57 2DG")).toBe("wales");
    expect(suggestNation("SW1A 1AA")).toBe("england");
    expect(suggestNation("GU1 1AA")).toBe("england");
  });

  it("leaves border areas and unreadable input to the person", () => {
    expect(suggestNation("SY1 1AA")).toBeNull();
    expect(suggestNation("CH5 1AA")).toBeNull();
    expect(suggestNation("HR1 1AA")).toBeNull();
    expect(suggestNation("LD7 1AA")).toBeNull();
    expect(suggestNation("TD12 4AA")).toBeNull();
    expect(suggestNation(null)).toBeNull();
    expect(suggestNation("")).toBeNull();
    expect(suggestNation("12345")).toBeNull();
  });

  it("Berwick-upon-Tweed (TD15) is in England although TD is a Scottish area", () => {
    expect(suggestNation("TD15 1AA")).toBe("england");
    expect(suggestNation("TD1 1AA")).toBe("scotland");
  });
});
