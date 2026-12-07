import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";
import type { Workspace } from "@/core/tenancy";
import type { PropertyScope } from "@/core/properties";
import type { PermissionKey } from "@/core/permissions";
import type { ModuleKey } from "@/core/modules";

/**
 * The overview's after-first-paint reads (calendar month, food safety figures) are server
 * actions anyone can call: each must resolve the workspace, check the card's own gate and
 * validate its input before it reads anything.
 */

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as "app" }),
}));

const mocks = vi.hoisted(() => ({
  getWorkspace: vi.fn(),
  getPropertyScope: vi.fn(),
  loadCalendar: vi.fn(),
  loadFoodSafetyWeek: vi.fn(),
  loadAllergenCounts: vi.fn(),
}));
vi.mock("@/core/tenancy", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/core/tenancy")>()),
  getWorkspace: mocks.getWorkspace,
}));
vi.mock("@/core/properties", () => ({ getPropertyScope: mocks.getPropertyScope }));
vi.mock("./data", () => ({
  loadCalendar: mocks.loadCalendar,
  loadFoodSafetyWeek: mocks.loadFoodSafetyWeek,
  loadAllergenCounts: mocks.loadAllergenCounts,
}));

const { loadCalendarMonth, loadFoodSafetyFigures } = await import("./actions");

function ws(modules: ModuleKey[], permissions: PermissionKey[]): Workspace {
  return {
    user: { id: "u", email: "a@b.c", fullName: "Priya Shah", aal: "aal1", isAnonymous: false },
    organisation: { id: "org", slug: "oakmere-demo", name: "Oakmere", dashboard_widgets: [] },
    permissions: new Set(permissions),
    enabledModules: new Set(modules),
  } as unknown as Workspace;
}
const scope: PropertyScope = {
  mode: "one",
  current: { id: "loc", name: "Oakmere House" },
  properties: [{ id: "loc", name: "Oakmere House" }],
  locationIds: ["loc"],
};
const ok = <T>(data: T) => ({ data, error: null });
const hidden = { data: null, error: "hidden" };
const failed = { data: null, error: "failed" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getPropertyScope.mockResolvedValue(scope);
  mocks.loadCalendar.mockResolvedValue({
    events: ok([
      {
        id: "e1",
        title: "Wedding",
        startsAt: "2027-01-09T14:00:00Z",
        endsAt: "2027-01-09T23:00:00Z",
        guests: 80,
        space: "Garden room",
      },
    ]),
    leave: hidden,
  });
  mocks.loadFoodSafetyWeek.mockResolvedValue(
    ok([
      {
        location_id: "loc",
        equipment_days: 10,
        equipment_days_logged: 9,
        cleaning_due: 4,
        cleaning_done: 2,
        deliveries: 3,
        deliveries_rejected: 1,
        deliveries_with_issue: 0,
      },
    ]),
  );
  mocks.loadAllergenCounts.mockResolvedValue(ok({ approved: 5, total: 7 }));
});

describe("loadCalendarMonth", () => {
  const events = () => ws(["events"], ["events.manage"]);

  it("rejects a malformed organisation slug before loading the workspace", async () => {
    const r = await loadCalendarMonth({ orgSlug: "../Not a slug", month: "2027-01" });
    expect(r.status).toBe("error");
    expect(mocks.getWorkspace).not.toHaveBeenCalled();
    expect(mocks.loadCalendar).not.toHaveBeenCalled();
  });

  it("refuses someone who can see neither events nor leave", async () => {
    mocks.getWorkspace.mockResolvedValue(ws(["events"], []));
    const r = await loadCalendarMonth({ orgSlug: "oakmere-demo", month: "2027-01" });
    expect(r.status).toBe("error");
    expect(mocks.loadCalendar).not.toHaveBeenCalled();
  });

  it("rejects anything but a YYYY-MM month in range", async () => {
    mocks.getWorkspace.mockResolvedValue(events());
    for (const month of ["2027-13", "2027-1", "27-01", "2027-01-01", "../x", "1999-12", ""]) {
      const r = await loadCalendarMonth({ orgSlug: "oakmere-demo", month });
      expect(r.status, month).toBe("error");
    }
    const r = await loadCalendarMonth({ orgSlug: "oakmere-demo", month: 202701 as never });
    expect(r.status).toBe("error");
    expect(mocks.loadCalendar).not.toHaveBeenCalled();
  });

  it("loads the month for the property scope and returns the grid and day lists", async () => {
    const w = events();
    mocks.getWorkspace.mockResolvedValue(w);
    const r = await loadCalendarMonth({ orgSlug: "oakmere-demo", month: "2027-01" });
    expect(mocks.getWorkspace).toHaveBeenCalledWith("oakmere-demo");
    expect(mocks.loadCalendar).toHaveBeenCalledWith(w, scope, "2027-01");
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    expect(r.view.month).toBe("2027-01");
    expect(r.view.title).toBe("January 2027");
    expect(r.view.failed).toBe(false);
    expect(r.view.days["2027-01-09"].items[0].title).toBe("Wedding");
    expect(r.view.cells.flat().find((c) => c.day === "2027-01-09")?.count).toBe(1);
  });

  it("says when part of the month could not be read", async () => {
    mocks.getWorkspace.mockResolvedValue(ws(["events", "rota"], ["events.manage"]));
    mocks.loadCalendar.mockResolvedValue({ events: ok([]), leave: failed });
    const r = await loadCalendarMonth({ orgSlug: "oakmere-demo", month: "2027-01" });
    expect(r.status === "ok" && r.view.failed).toBe(true);
  });
});

describe("loadFoodSafetyFigures", () => {
  const reporter = () => ws(["food_safety", "reporting", "allergens"], ["reports.view"]);

  it("rejects a malformed organisation slug before loading the workspace", async () => {
    const r = await loadFoodSafetyFigures({ orgSlug: "BAD SLUG" });
    expect(r.status).toBe("error");
    expect(mocks.getWorkspace).not.toHaveBeenCalled();
  });

  it("refuses without food safety, reporting and reports.view", async () => {
    mocks.getWorkspace.mockResolvedValue(ws(["food_safety", "reporting"], []));
    const r = await loadFoodSafetyFigures({ orgSlug: "oakmere-demo" });
    expect(r.status).toBe("error");
    expect(mocks.loadFoodSafetyWeek).not.toHaveBeenCalled();
    expect(mocks.loadAllergenCounts).not.toHaveBeenCalled();
  });

  it("gives the parts of the score, deliveries and dishes", async () => {
    const w = reporter();
    mocks.getWorkspace.mockResolvedValue(w);
    const r = await loadFoodSafetyFigures({ orgSlug: "oakmere-demo" });
    expect(mocks.loadFoodSafetyWeek).toHaveBeenCalledWith(w, scope, expect.any(String));
    expect(r).toEqual({
      status: "ok",
      figures: {
        parts: {
          temperatures: { done: 9, due: 10, pct: 90 },
          cleaning: { done: 2, due: 4, pct: 50 },
        },
        deliveries: "3 deliveries, 1 rejected or with an issue",
        dishes: "Dishes approved: 5 of 7",
        failed: false,
      },
    });
  });

  it("marks a failed read as failed instead of showing zeros", async () => {
    mocks.getWorkspace.mockResolvedValue(reporter());
    mocks.loadFoodSafetyWeek.mockResolvedValue(failed);
    const r = await loadFoodSafetyFigures({ orgSlug: "oakmere-demo" });
    expect(r.status === "ok" && r.figures).toEqual({
      parts: null,
      deliveries: null,
      dishes: "Dishes approved: 5 of 7",
      failed: true,
    });
  });
});
