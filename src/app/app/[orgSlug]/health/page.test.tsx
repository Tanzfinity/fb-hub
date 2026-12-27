import { beforeEach, describe, expect, it, vi } from "vitest";

const ws = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("@/core/tenancy", () => ({ getWorkspace: async () => ws.current }));
vi.mock("@/core/properties", () => ({ getPropertyScope: async () => ({ mode: "all" }) }));
vi.mock("@/components/app-shell/page-header", () => ({ PageHeader: () => null }));
const loadHealth = vi.hoisted(() => vi.fn(async () => null));
vi.mock("../_dashboard/data", () => ({ loadHealth }));
vi.mock("../_dashboard/health-panel", () => ({
  healthAreas: () => ["staffing"],
  HealthByArea: () => null,
  HealthPanel: () => null,
}));

import HealthPage from "./page";

const open = () => HealthPage({ params: Promise.resolve({ orgSlug: "x" }) } as never);
const person = (over: Record<string, unknown>) => ({
  workspaceLevel: "department",
  permissions: new Set<string>(),
  departmentIds: new Set(["d1"]),
  managedDepartmentIds: new Set(["d1"]),
  wholePropertyLocationIds: new Set<string>(),
  ...over,
});

describe("the operational health page", () => {
  beforeEach(() => loadHealth.mockClear());

  it.each([
    ["a team member", { workspaceLevel: "staff" }],
    ["a department manager", {}],
    ["a department manager without a department", { managedDepartmentIds: new Set() }],
  ])("is not there for %s, whose Home never shows the score", async (_who, over) => {
    ws.current = person(over);
    await expect(open()).rejects.toThrow("NOT_FOUND");
    expect(loadHealth).not.toHaveBeenCalled();
  });

  it.each([
    ["management", { workspaceLevel: "management" }],
    ["someone covering a whole property", { wholePropertyLocationIds: new Set(["l1"]) }],
  ])("opens for %s, whose Home is the Overview", async (_who, over) => {
    ws.current = person(over);
    await expect(open()).resolves.toBeTruthy();
    expect(loadHealth).toHaveBeenCalledOnce();
  });
});
