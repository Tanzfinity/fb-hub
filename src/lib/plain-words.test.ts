import { expect, it } from "vitest";
import { plainWords } from "./plain-words";

it("leaves the marks out and reads as one line", () => {
  expect(
    plainWords("## Service\n**Covers:** 60 for lunch.\n\n- Show-round at 15:00\n- Use the **rea"),
  ).toBe("Service, Covers: 60 for lunch. Show-round at 15:00, Use the rea");
});

it("keeps signs that are not marks", () => {
  expect(plainWords("2 * 3 tables, 15:00-17:00, #1\n-18 is right")).toBe(
    "2 * 3 tables, 15:00-17:00, #1, -18 is right",
  );
});
