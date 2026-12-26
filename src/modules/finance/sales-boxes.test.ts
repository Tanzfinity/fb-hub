import { describe, expect, it } from "vitest";
import { boxOf, savedBox, serverBox } from "./sales-boxes";

describe("a monthly sales box beside what is saved", () => {
  it("shows a colleague's newer amount when nothing was typed", () => {
    expect(serverBox(boxOf("10.00"), "20.00")).toEqual(boxOf("20.00"));
    expect(serverBox(boxOf(""), "20.00")).toEqual(boxOf("20.00"));
    expect(serverBox(boxOf("10.00"), "")).toEqual(boxOf(""));
  });
  it("keeps typed words, compares with the newer amount from then on, and says what it is", () => {
    const typed = { ...boxOf("10.00"), text: "30" };
    expect(serverBox(typed, "20.00")).toEqual({ text: "30", was: "20.00", newer: "20.00" });
    expect(serverBox(typed, "")).toEqual({ text: "30", was: "", newer: "" });
    // unreadable words are kept too
    expect(serverBox({ ...typed, text: "3o" }, "20.00").text).toBe("3o");
  });
  it("an amount typed another way than it was saved is not unsaved typing", () => {
    expect(serverBox({ ...boxOf("1700.00"), text: "1,700" }, "")).toEqual(boxOf(""));
  });
  it("the same amount is not a difference", () => {
    expect(serverBox({ ...boxOf(""), text: "1,100" }, "1100.00")).toEqual(boxOf("1100.00"));
  });
  it("moves on after its own save, and keeps what was typed while it was saving", () => {
    expect(savedBox({ text: "1,100", was: "", newer: "5.00" }, "1100.00")).toEqual(
      boxOf("1100.00"),
    );
    expect(savedBox({ text: "1,200", was: "", newer: null }, "1100.00")).toEqual({
      text: "1,200",
      was: "1100.00",
      newer: null,
    });
    // the page's own copy arrives after that and changes nothing
    const next = { text: "1,200", was: "1100.00", newer: null };
    expect(serverBox(next, "1100.00")).toEqual(next);
  });
});
