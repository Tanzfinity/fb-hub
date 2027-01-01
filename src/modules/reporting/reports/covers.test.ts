import { describe, expect, it } from "vitest";
import { checkPeriod, downloadOf, ReportBusy, ReportTooLong } from "./covers";

const scope = {
  from: "2025-03-10",
  to: "2026-11-12",
  location: "loc",
  locations: [{ id: "loc", name: "Site A" }],
};

describe("what a download says it holds", () => {
  it("is the period and property asked for", () => {
    expect(downloadOf("rota", scope, undefined)).toEqual({
      slug: "rota-site-a-2025-03-10-to-2026-11-12",
      detail: { from: "2025-03-10", to: "2026-11-12", locationId: "loc" },
    });
    expect(downloadOf("rota", { ...scope, location: "all" }, undefined).slug).toContain(
      "all-properties",
    );
  });
  it("is what the file really covers when the report says so", () => {
    expect(
      downloadOf("profit-and-loss", scope, {
        from: "2025-12-01",
        to: "2026-11-30",
        place: { id: null, name: "Whole business" },
      }),
    ).toEqual({
      slug: "profit-and-loss-whole-business-2025-12-01-to-2026-11-30",
      detail: { from: "2025-12-01", to: "2026-11-30", locationId: null },
    });
  });
  it("a report that is still being worked out is not a broken page", () => {
    expect(new ReportBusy()).toBeInstanceOf(Error);
  });
  it("a period that is too long is refused with the longest one, an old year never", () => {
    expect(() => checkPeriod(92, "2007-01-01", "2026-12-31")).toThrow(ReportTooLong);
    expect(() => checkPeriod(366, "2007-01-01", "2007-12-31")).not.toThrow();
    expect(() => checkPeriod(undefined, "2007-01-01", "2026-12-31")).not.toThrow();
  });
});
