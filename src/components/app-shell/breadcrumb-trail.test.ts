import { describe, expect, it } from "vitest";
import { trailFor } from "./breadcrumb-trail";
import { OWNER_MENUS } from "./test-menus";

const trail = (path: string) => trailFor(OWNER_MENUS, `/app/x${path}`);

describe("trailFor", () => {
  it("names the menu, then links the menu page the address sits under", () => {
    expect(trail("/tasks/t1")).toEqual([
      { label: "Operations" },
      { label: "Tasks", href: "/app/x/tasks" },
    ]);
    expect(trail("/stock/waste/new").at(-1)?.href).toBe("/app/x/stock/waste");
  });

  it("does not repeat a menu named after its page", () => {
    const events = OWNER_MENUS.map((m) =>
      m.key === "events" ? { ...m, label: m.columns[0].pages[0].label } : m,
    );
    expect(trailFor(events, "/app/x/events/abc/sheet")).toEqual([
      { label: "Events and function sheets", href: "/app/x/events" },
    ]);
  });

  it("shows no trail on a menu page, a department's page, or outside the menus", () => {
    for (const path of [
      "/events",
      "/maintenance",
      "/departments/6f1c1d3e-8a3b-4c4f-9a43-2a3a3f0e1a11",
      "/areas/events",
      "/nowhere/1",
      "/settings/roles/r1",
      "",
    ])
      expect(trail(path), path).toEqual([]);
  });
});
