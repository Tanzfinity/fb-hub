import { describe, expect, it } from "vitest";
import { suggestNation } from "./jurisdiction";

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
