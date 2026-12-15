import { describe, expect, it } from "vitest";
import { lateTabs, tabCounts, tabCountsStatus } from "./tab-counts";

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

describe("lateTabs (Option A, owner 12/12/2026)", () => {
  const row = (
    link: string,
    due_at: string | null,
    snoozed_until: string | null = null,
    kind = "task_overdue",
  ) => ({ link, due_at, snoozed_until, kind });
  it("names the tabs holding an open item past its due time", () => {
    expect(
      lateTabs(
        [
          row("/app/x/rota/timesheets/1", "2026-12-12T11:00:00Z"),
          row("/app/x/rota", "2026-12-12T13:00:00Z"),
          row("/app/x/staff/abc", null),
        ],
        tabs,
        now,
      ),
    ).toEqual(["/app/x/rota/timesheets"]);
  });

  it("leaves out snoozed items, items outside the tabs and bad dates", () => {
    expect(
      lateTabs(
        [
          row("/app/x/rota", "2026-12-10T00:00:00Z", "2026-12-13T00:00:00Z"),
          row("/app/x/tasks/9", "2026-12-10T00:00:00Z"),
          row("/app/x/staff", "not a date"),
          // An approval's due_at is when it was submitted, not a deadline: never late.
          row("/app/x/staff/abc", "2026-12-01T00:00:00Z", null, "leave_request"),
        ],
        tabs,
        now,
      ),
    ).toEqual([]);
  });
});

describe("tabCountsStatus (owner, 15/12/2026)", () => {
  it("answers 200 with counts, 400 for a bad request and 503 when the database could not be read", () => {
    expect(tabCountsStatus({ counts: {}, late: [] })).toBe(200);
    expect(tabCountsStatus("invalid")).toBe(400);
    expect(tabCountsStatus(null)).toBe(503);
  });

  it("the route uses it, and the loader tells a bad request apart from a failed read", async () => {
    const { readFileSync } = await import("node:fs");
    const route = readFileSync("src/app/app/[orgSlug]/tab-counts/route.ts", "utf8");
    expect(route).toContain("status: tabCountsStatus(result)");
    expect(route).toMatch(/result && result !== "invalid" \? result : null/);
    const loader = readFileSync("src/components/app-shell/tab-counts-server.ts", "utf8");
    expect(loader).toMatch(/if \(!parsed\.success\) return "invalid";/);
  });
});
