import { describe, expect, it } from "vitest";
import { suggestedTemplateId } from "./template-choice";

const choices = [
  { id: "t1", event_type: "wedding" as const },
  { id: "t2", event_type: "party" as const },
  { id: "t3", event_type: "party" as const },
  { id: "t4", event_type: null },
];

describe("suggestedTemplateId", () => {
  it("selects the only template of that type", () => {
    expect(suggestedTemplateId(choices, "wedding", "", false)).toBe("t1");
  });
  it("selects nothing when several templates share the type", () => {
    expect(suggestedTemplateId(choices, "party", "t1", false)).toBe("");
  });
  it("selects nothing when none has the type (templates with no type never match)", () => {
    expect(suggestedTemplateId(choices, "meeting", "t1", false)).toBe("");
  });
  it("keeps a template picked by hand", () => {
    expect(suggestedTemplateId(choices, "wedding", "t2", true)).toBe("t2");
    expect(suggestedTemplateId(choices, "wedding", "", true)).toBe("");
  });
});
