import { describe, expect, it } from "vitest";
import { monitoringShown } from "./monitoring";

const m = { expected: 0, problems: 0 };

describe("monitoringShown", () => {
  it("never says 'no problems' about a control point with no records linked to it", () => {
    expect(monitoringShown([], m)).toBe("unlinked");
  });
  it("does not count deliveries as records that are due", () => {
    expect(monitoringShown([{ type: "deliveries" }], m)).toBe("deliveries");
    expect(monitoringShown([{ type: "deliveries" }], { expected: 0, problems: 2 })).toBe(
      "deliveries",
    );
  });
  it("counts equipment and cleaning, and says so when nothing was due yet", () => {
    expect(monitoringShown([{ type: "equipment" }], { expected: 7, problems: 0 })).toBe("records");
    expect(monitoringShown([{ type: "equipment" }], { expected: 0, problems: 1 })).toBe("records");
    expect(monitoringShown([{ type: "cleaning_task" }], m)).toBe("nothing_due");
    expect(
      monitoringShown([{ type: "deliveries" }, { type: "equipment" }], {
        expected: 7,
        problems: 0,
      }),
    ).toBe("records");
  });
});
