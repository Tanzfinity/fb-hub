import { describe, expect, it } from "vitest";
import { NOTIFICATION_AREAS, parseNotificationSettings } from "./notification-settings";

const allOn = Object.fromEntries(NOTIFICATION_AREAS.map((a) => [`push_${a}`, "on"]));

describe("parseNotificationSettings", () => {
  it("has the areas the database accepts", () => {
    expect(NOTIFICATION_AREAS).toEqual([
      "rota",
      "operations",
      "safety",
      "maintenance",
      "events",
      "stock",
      "people",
      "general",
    ]);
  });

  it("turns unticked areas into the push-off list", () => {
    const rest = Object.fromEntries(
      Object.entries(allOn).filter(([k]) => k !== "push_stock" && k !== "push_events"),
    );
    expect(parseNotificationSettings({ ...rest, quiet_from: "", quiet_to: "" })).toEqual({
      ok: true,
      value: { pushOff: ["events", "stock"], quietFrom: null, quietTo: null },
    });
  });

  it("accepts quiet hours across midnight", () => {
    expect(parseNotificationSettings({ ...allOn, quiet_from: "22:00", quiet_to: "07:30" })).toEqual(
      {
        ok: true,
        value: { pushOff: [], quietFrom: "22:00", quietTo: "07:30" },
      },
    );
  });

  it("refuses half-set, equal or badly written quiet hours", () => {
    for (const [from, to] of [
      ["22:00", ""],
      ["", "07:00"],
      ["08:00", "08:00"],
      ["25:00", "07:00"],
      ["7pm", "07:00"],
    ])
      expect(parseNotificationSettings({ ...allOn, quiet_from: from, quiet_to: to }).ok).toBe(
        false,
      );
  });

  it("ignores fields for areas it does not know", () => {
    expect(
      parseNotificationSettings({ ...allOn, push_spa_health: "on", quiet_from: "", quiet_to: "" }),
    ).toEqual({ ok: true, value: { pushOff: [], quietFrom: null, quietTo: null } });
  });
});
