import { expect, it } from "vitest";
import { joinWords } from "./join-words";

it("says each word once and leaves out what is missing", () => {
  expect(joinWords(["General Manager", "General manager", null, "Onboarding 1/6"])).toBe(
    "General Manager · Onboarding 1/6",
  );
  expect(joinWords(["Kitchen", "Kitchen fridge", false, undefined, ""])).toBe(
    "Kitchen · Kitchen fridge",
  );
});
