import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// A failed read says so: never "no open jobs", a nought or "no equipment yet".
let failed: string[] = [];
function table(name: string) {
  const answer = failed.includes(name)
    ? { data: null, error: { code: "57014", message: "timeout" } }
    : { data: [], error: null };
  const q: Record<string, unknown> = {
    then: (ok: (v: unknown) => unknown) => Promise.resolve(answer).then(ok),
  };
  for (const m of ["select", "eq", "in", "is", "not", "or", "order", "limit"]) q[m] = () => q;
  return q;
}
vi.mock("@/components/other-property-line", () => ({ OtherPropertyLine: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from: table }) }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (ns: string) => (key: string) => `${ns}.${key}`,
}));
vi.mock("next-intl", () => ({ useTranslations: (ns: string) => (key: string) => `${ns}.${key}` }));
vi.mock("@/core/tenancy", () => ({
  can: () => true,
  requireModule: () => undefined,
  getWorkspace: async () => ({
    organisation: { id: "o", slug: "s", name: "Test" },
    user: { id: "u" },
    enabledModules: new Set(["maintenance"]),
  }),
}));
vi.mock("@/core/people", () => ({
  listPeople: async () => [],
  listPeopleEver: async () => [],
  withCurrent: async () => [],
  displayName: () => "",
}));
vi.mock("@/core/properties", () => ({
  getCurrentProperty: async () => ({ current: { id: "l", name: "House" } }),
}));
vi.mock("@/core/property-limits", () => ({ propertyLimits: async () => ({ failed: false }) }));
vi.mock("@/core/department-limits", () => ({
  workspaceAt: (ws: unknown) => ({ ws, limited: () => false }),
}));
vi.mock("@/components/app-shell/page-header", () => ({
  PageHeader: ({ visual }: { visual?: React.ReactNode }) => <header>{visual}</header>,
}));
vi.mock("@/components/app-shell/section-tabs", () => ({ MaintenanceTabs: () => null }));
vi.mock("@/components/ui/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("@/components/forms/action-form", () => ({ ActionForm: () => null }));
vi.mock("@/modules/maintenance/actions", () => ({ importFoodSafetyEquipment: () => undefined }));

const props = { params: Promise.resolve({ orgSlug: "s" }), searchParams: Promise.resolve({}) };
const jobs = async () => {
  const { default: Page } = await import("./page");
  return renderToStaticMarkup(await Page(props as never));
};
const equipment = async () => {
  const { default: Page } = await import("./equipment/page");
  return renderToStaticMarkup(await Page(props as never));
};

describe("maintenance pages when a read fails", () => {
  beforeEach(() => {
    failed = [];
  });

  it("says there are no jobs only when the read worked", async () => {
    expect(await jobs()).toContain("maintenance.none");
    failed = ["mt_jobs"];
    const html = await jobs();
    expect(html).toContain("maintenance.loadFailed");
    for (const calm of ["openJobsNone", "hero.none", "maintenance.none"])
      expect(html).not.toContain(calm);
  });

  it("says there is no equipment only when the read worked", async () => {
    expect(await equipment()).toContain("maintenance.register.none");
    failed = ["mt_assets"];
    const html = await equipment();
    expect(html).toContain("maintenance.register.loadFailed");
    expect(html).not.toContain("maintenance.register.none");
  });
});
