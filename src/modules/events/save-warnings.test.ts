import { describe, expect, it } from "vitest";
import { isSaveWarning, pickSaveWarning, savedDestination } from "./save-warnings";

describe("save warnings", () => {
  it("names every part that failed, or nothing", () => {
    expect(pickSaveWarning({ answersFailed: true, templateFailed: true })).toBe(
      "answersAndTemplateFailed",
    );
    expect(pickSaveWarning({ answersFailed: true, templateFailed: false })).toBe("answersNotSaved");
    expect(pickSaveWarning({ answersFailed: false, templateFailed: true })).toBe(
      "templateNotApplied",
    );
    expect(pickSaveWarning({ answersFailed: false, templateFailed: false })).toBeNull();
  });
  it("builds the redirect with a code only", () => {
    expect(savedDestination("/app/x", "e1", null)).toBe("/app/x/events/e1?saved=1");
    expect(savedDestination("/app/x", "e1", "answersNotSaved")).toBe(
      "/app/x/events/e1?saved=1&warning=answersNotSaved",
    );
  });
  it("allow-lists codes", () => {
    expect(isSaveWarning("templateNotApplied")).toBe(true);
    expect(isSaveWarning("answersAndTemplateFailed")).toBe(true);
    expect(isSaveWarning("Booking saved, but evil")).toBe(false);
    expect(isSaveWarning(undefined)).toBe(false);
  });
});
