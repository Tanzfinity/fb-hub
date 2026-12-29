import { expect, it } from "vitest";
import { undecided } from "./shared";

it("asks for a decision while something matches and nobody decided", () => {
  expect(undecided({ prompts: ["over_7"], report_choice: "open" })).toBe(true);
  expect(undecided({ prompts: ["specified"], report_choice: "advice" })).toBe(true);
  expect(undecided({ prompts: ["specified"], report_choice: "reported" })).toBe(false);
  expect(undecided({ prompts: ["death"], report_choice: "not_reportable" })).toBe(false);
  expect(undecided({ prompts: ["over_3"], report_choice: "open" })).toBe(false);
  expect(undecided({ prompts: [], report_choice: "open" })).toBe(false);
});
