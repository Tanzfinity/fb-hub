import { describe, expect, it } from "vitest";
import { tabCounts } from "./tab-counts";

const now = Date.parse("2026-12-12T12:00:00Z");
const item = (link: string, snoozed_until: string | null = null) => ({ link, snoozed_until });
const tabs = ["/app/x/rota", "/app/x/rota/timesheets", "/app/x/staff", "/app/x/areas/people"];

describe("tabCounts", () => {
  it("counts open items under each tab, giving each item to the closest tab", () => {
    const out = tabCounts(
      [
        item("/app/x/rota?week=2026-12-14"),
        item("/app/x/rota/timesheets/123"),
        item("/app/x/rota/timesheets"),
        item("/app/x/staff/abc#training"),
        item("/app/x/tasks/9"),
      ],
      tabs,
      now,
    );
    expect(out).toEqual({ "/app/x/rota": 1, "/app/x/rota/timesheets": 2, "/app/x/staff": 1 });
  });

  it("leaves out snoozed items and never matches a longer name (rotas is not rota)", () => {
    const out = tabCounts(
      [
        item("/app/x/rota", "2026-12-13T00:00:00Z"),
        item("/app/x/rotas"),
        item("/app/x/rota", "2026-12-11T00:00:00Z"),
      ],
      tabs,
      now,
    );
    expect(out).toEqual({ "/app/x/rota": 1 });
  });
});
