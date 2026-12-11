import { describe, expect, it } from "vitest";
import { explanationFor } from "./explanation";

const fields = (text: string) => ({
  points: [{ text, anchors: ["s1"], quote: "the quoted words here" }],
  duties: [],
  dates: [],
  still_to_verify: [],
});

describe("explanationFor", () => {
  it("prefers the newest live explanation over a newer practice one", () => {
    const out = explanationFor([
      { method: "ai_practice", fields: fields("practice"), created_at: "2026-12-11T10:00:00Z" },
      { method: "ai_live", fields: fields("old live"), created_at: "2026-12-01T10:00:00Z" },
      { method: "ai_live", fields: fields("new live"), created_at: "2026-12-05T10:00:00Z" },
    ]);
    expect(out?.method).toBe("ai_live");
    expect(out?.fields.points[0].text).toBe("new live");
  });

  it("ignores rows that are not in the form and rules analyses", () => {
    const out = explanationFor([
      { method: "ai_live", fields: { points: "nonsense" }, created_at: "2026-12-11T10:00:00Z" },
      { method: "rules", fields: fields("rules"), created_at: "2026-12-11T11:00:00Z" },
      { method: "ai_practice", fields: fields("practice"), created_at: "2026-12-01T10:00:00Z" },
    ]);
    expect(out).toEqual({ method: "ai_practice", fields: fields("practice") });
  });

  it("gives null when there is nothing usable", () => {
    expect(explanationFor([])).toBeNull();
    expect(
      explanationFor([{ method: "ai_live", fields: null, created_at: "2026-12-11T10:00:00Z" }]),
    ).toBeNull();
  });
});
