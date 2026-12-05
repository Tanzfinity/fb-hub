import { describe, expect, it } from "vitest";
import { scheduledGrants } from "./scheduled-grants";

const NOW = "2026-12-05T12:00:00Z";
const g = (id: string, valid_from: string, valid_to: string | null) => ({
  id,
  kind: "module" as const,
  module_key: "stock",
  package_key: null,
  source: "manual",
  valid_from,
  valid_to,
  note: null,
  active: false,
});

describe("scheduledGrants", () => {
  it("lists grants that start later, soonest first", () => {
    const later = g("b", "2027-02-01T00:00:00Z", null);
    const sooner = g("a", "2027-01-01T00:00:00Z", null);
    expect(scheduledGrants([later, sooner], NOW).map((x) => x.id)).toEqual(["a", "b"]);
  });
  it("leaves out running, ended and cancelled grants", () => {
    const running = { ...g("r", "2026-12-01T00:00:00Z", null), active: true };
    const ended = g("e", "2026-11-01T00:00:00Z", "2026-11-30T00:00:00Z");
    // cancelling a future grant ends it on its start date
    const cancelled = g("c", "2027-01-01T00:00:00Z", "2027-01-01T00:00:00Z");
    expect(scheduledGrants([running, ended, cancelled], NOW)).toEqual([]);
  });
});
