import { describe, expect, it } from "vitest";
import { briefingHref, briefingsHere } from "./phone-cards-shape";

const b = (id: string, location_id: string | null) => ({ id, title: id, location_id });

describe("today's briefing card", () => {
  it("shows the property's own briefings and the whole business's, in the order given", () => {
    const rows = [b("1", "p1"), b("2", "p2"), b("3", null)];
    expect(briefingsHere(rows, ["p1"]).map((r) => r.id)).toEqual(["1", "3"]);
    expect(briefingsHere(rows, []).map((r) => r.id)).toEqual(["3"]);
  });

  it("opens the briefing when there is one, else the list", () => {
    expect(briefingHref("/app/x", [b("1", null)])).toBe("/app/x/briefings/1");
    expect(briefingHref("/app/x", [])).toBe("/app/x/briefings");
    expect(briefingHref("/app/x", [b("1", null), b("2", null)])).toBe("/app/x/briefings");
  });
});
