import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const overviewRead = vi.fn();
const h = vi.hoisted(() => ({
  ws: {} as Record<string, unknown>,
  loaded: {} as unknown,
  accepted: true,
  asked: null as string | null,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (n: string) => (n === "x-requested-path" ? h.asked : null) }),
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
  notFound: () => {
    throw new Error("notFound");
  },
}));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (k: string) => k }));
vi.mock("@/i18n/request", () => ({ timeZone: "Europe/London" }));
vi.mock("@/core/tenancy", () => ({ getWorkspace: async () => h.ws }));
vi.mock("@/core/legal", () => ({ hasAcceptedAcceptableUseIn: async () => h.accepted }));
vi.mock("@/core/properties", () => ({
  propertyCookie: () => "p",
  listMyProperties: async () => [],
  getPropertyScope: async () => {
    overviewRead("scope");
    return { mode: "one", current: null, properties: [], locationIds: [] };
  },
}));
vi.mock("@/core/workspace-prefs", () => ({
  getPreference: async () => overviewRead("pref"),
  getTemplate: async () => {
    overviewRead("template");
    return { doc: null, mandatoryKeys: [] };
  },
  layoutFor: () => [],
}));
vi.mock("@/core/home", async () => ({
  ...(await vi.importActual<object>("@/core/home-rule")),
  loadHomeDepartments: async () => h.loaded,
}));
vi.mock("@/components/app-shell/app-shell", () => ({ AppShell: () => null }));
vi.mock("@/components/app-shell/needs-from-page", () => ({ NeedsFromPage: () => null }));
vi.mock("@/components/forms/notices", () => ({ NoticeProvider: () => null }));
vi.mock("@/components/app-shell/page-header", () => ({
  PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}));
vi.mock("@/components/staff-home/staff-home", () => ({ StaffHome: () => <p>staff home</p> }));
vi.mock("./_dashboard/registry", () => ({ DASHBOARD_CARDS: [] }));
vi.mock("./_dashboard/grid", () => ({ OverviewGrid: () => null }));
vi.mock("./_dashboard/your-areas", () => ({ YourAreas: () => null }));
vi.mock("./_dashboard/open-items", () => ({ OpenItemsStatus: () => null }));
vi.mock("./_dashboard/phone-today", () => ({ ManagerPhoneToday: () => null }));
vi.mock("@/components/workspace/customise-board", () => ({
  CustomiseBoard: () => <p>overview</p>,
}));
vi.mock("@/components/workspace/customise-labels", () => ({
  cardNames: async () => ({}),
  customiseLabels: async () => ({}),
}));
vi.mock("./departments/_lib/department-home", () => ({
  preloadFirstPanel: () => {},
  DepartmentHome: (p: { dept: { id: string }; departments: unknown[]; atHome: boolean }) => (
    <p>{`department ${p.dept.id} of ${p.departments.length} home ${p.atHome}`}</p>
  ),
}));

const Page = (await import("./page")).default;
const Layout = (await import("./layout")).default;

/** Runs the page and its own small async parts, then draws them. */
async function draw(dept?: string) {
  let el = (await Page({
    params: Promise.resolve({ orgSlug: "x" }),
    searchParams: Promise.resolve(dept ? { dept } : {}),
  } as never)) as ReactElement;
  while (typeof el.type === "function" && el.type.constructor.name === "AsyncFunction")
    el = await (el.type as (p: unknown) => Promise<ReactElement>)(el.props);
  return renderToStaticMarkup(el);
}

const depts = [
  { id: "bar", name: "Bar", kind: "bar", location_id: "A", locationName: "Oakmere" },
  { id: "k", name: "Kitchen", kind: "kitchen", location_id: "A", locationName: "Oakmere" },
];

beforeEach(() => {
  overviewRead.mockClear();
  h.accepted = true;
  h.asked = null;
  h.loaded = { ok: true, departments: depts, mainId: "k" };
  h.ws = {
    organisation: { id: "org", slug: "x", name: "Oakmere" },
    user: { fullName: "Sam Lee", email: null },
    workspaceLevel: "department",
    permissions: new Set(["reports.view"]),
    departmentIds: new Set(["k", "bar"]),
    managedDepartmentIds: new Set(["k", "bar"]),
    wholePropertyLocationIds: new Set(),
  };
});

describe("the workspace home", () => {
  it("opens a department manager on their main department, with none of the Overview's reads", async () => {
    expect(await draw()).toContain("department k of 2 home true");
    expect(overviewRead).not.toHaveBeenCalled();
  });
  it("switches with ?dept=, and treats an unknown department as none", async () => {
    expect(await draw("bar")).toContain("department bar of 2");
    expect(await draw("someone-elses")).toBe(await draw());
  });
  it("says so and offers another try when the departments cannot be read", async () => {
    h.loaded = { ok: false };
    const html = await draw();
    expect(html).toContain("loadFailedTitle");
    expect(html).toContain('href="/app/x"');
    expect(html).not.toContain("overview");
    expect(overviewRead).not.toHaveBeenCalled();
  });
  it("gives the staff home, never the Overview, when no department is left", async () => {
    h.loaded = { ok: true, departments: [], mainId: null };
    expect(await draw()).toContain("staff home");
    h.ws.managedDepartmentIds = new Set();
    expect(await draw()).toContain("staff home");
    expect(overviewRead).not.toHaveBeenCalled();
  });
  it("keeps the Overview for managers and whole-property people, and the staff home for staff", async () => {
    h.ws.wholePropertyLocationIds = new Set(["A"]);
    expect(await draw()).toContain("overview");
    h.ws.workspaceLevel = "management";
    expect(await draw("k")).toContain("overview");
    h.ws.workspaceLevel = "staff";
    expect(await draw()).toContain("staff home");
  });
});

describe("accepting the policy first", () => {
  const go = () =>
    (Layout as (p: unknown) => Promise<unknown>)({
      children: null,
      params: Promise.resolve({ orgSlug: "x" }),
    });
  it.each<[string | null, string]>([
    ["/app/x/spa/diary?day=2026-12-22", "/app/x/spa/diary?day=2026-12-22"],
    [null, "/app/x"],
    ["//evil.com/app/x", "/app/x"],
    ["/\\evil.com", "/app/x"],
    ["/app/other/tasks", "/app/x"],
  ])("comes back to the page asked for (%s)", async (asked, next) => {
    h.accepted = false;
    h.asked = asked;
    await expect(go()).rejects.toThrow(`redirect /account/terms?next=${encodeURIComponent(next)}`);
  });
  it("does not redirect once accepted", async () => {
    await expect(go()).resolves.toBeTruthy();
  });
});
