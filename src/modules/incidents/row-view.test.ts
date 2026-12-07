import { describe, expect, it } from "vitest";
import { issueRowView } from "./row-view";

describe("issueRowView", () => {
  it("gives critical the solid red pill and a red row", () => {
    expect(issueRowView({ severity: "critical", status: "open" })).toEqual({
      pill: "critical",
      tone: "danger",
    });
  });

  it("makes high red, medium amber and low neutral", () => {
    expect(issueRowView({ severity: "high", status: "open" })).toEqual({
      pill: "danger",
      tone: "danger",
    });
    expect(issueRowView({ severity: "medium", status: "in_progress" })).toEqual({
      pill: "warning",
      tone: "warning",
    });
    expect(issueRowView({ severity: "low", status: "open" })).toEqual({
      pill: "neutral",
      tone: "accent",
    });
  });

  it("quietens a resolved issue's row but keeps its severity word", () => {
    expect(issueRowView({ severity: "critical", status: "resolved" })).toEqual({
      pill: "critical",
      tone: "neutral",
    });
  });
});
