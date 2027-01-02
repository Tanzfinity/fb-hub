import { Fragment, type ReactElement } from "react";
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
vi.mock("@/components/help/page-help", () => ({
  PageHelp: ({ guide }: { guide?: string }) => <span data-page-help-stub={guide ?? "by path"} />,
}));
vi.mock("@/components/staff-home/staff-home", () => ({
  StaffHome: ({ greeting }: { greeting: ReactElement }) => (
    <div>
      {greeting}
      <p>staff home</p>
    </div>
  ),
}));
vi.mock("./_home/home", () => ({ Home: () => <p>overview</p> }));
vi.mock("./_home/band", () => ({ dayPeriod: () => "evening" }));
vi.mock("./departments/_lib/department-home", () => ({
  preloadFirstPanel: () => {},
  DepartmentHome: (p: { dept: { id: string }; departments: unknown[]; atHome: boolean }) => (
    <p>{`department ${p.dept.id} of ${p.departments.length} home ${p.atHome}`}</p>
  ),
}));

const Page = (await import("./page")).default;
const Layout = (await import("./layout")).default;

/** Runs the page and its own small async parts, then draws them. */
async function draw(dept?: string, notice?: string) {
  const page = (await Page({
    params: Promise.resolve({ orgSlug: "x" }),
    searchParams: Promise.resolve({ ...(dept && { dept }), ...(notice && { notice }) }),
  } as never)) as ReactElement;
  const settle = async (el: ReactElement): Promise<ReactElement> => {
    while (typeof el.type === "function" && el.type.constructor.name === "AsyncFunction")
      el = await (el.type as (p: unknown) => Promise<ReactElement>)(el.props);
    return el;
  };
  // a notice stands beside the home, in a fragment
  const parts =
    page.type === Fragment ? (page.props as { children: ReactElement[] }).children : [page];
  return (await Promise.all(parts.map(settle))).map((el) => renderToStaticMarkup(el)).join("");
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

describe("back from a sign-in that led nowhere", () => {
  it("says what happened above every kind of home, for the codes it knows", async () => {
    for (const level of ["management", "department", "staff"]) {
      h.ws.workspaceLevel = level;
      const plain = await draw();
      for (const code of ["accounts_unknown", "accounts_unreachable"]) {
        const html = await draw(undefined, code);
        expect(html).toContain(code);
        expect(html.endsWith(plain)).toBe(true);
      }
      expect(await draw(undefined, "<b>anything</b>")).toBe(plain);
    }
  });
});

describe("help on the staff home", () => {
  it("has one help button beside the greeting, with the staff guide", async () => {
    h.ws.workspaceLevel = "staff";
    const html = await draw();
    expect(html.match(/data-page-help-stub/g)).toHaveLength(1);
    expect(html).toContain('data-page-help-stub="your-first-shift"');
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
