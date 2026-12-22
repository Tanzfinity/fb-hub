import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  ws: {} as Record<string, unknown>,
  home: "department" as "department" | "overview",
  read: vi.fn(async (): Promise<{ data: unknown; error: unknown }> => ({
    data: null,
    error: null,
  })),
  own: { ok: true, departments: [], mainId: null } as unknown,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT FOUND");
  },
}));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (k: string) => k }));
vi.mock("@/core/tenancy", async (load) => ({
  ...(await load<object>()),
  getWorkspace: async () => fake.ws,
}));
vi.mock("@/core/home", () => ({
  homeFor: () => fake.home,
  loadHomeDepartments: async () => fake.own,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const q: Record<string, unknown> = { maybeSingle: fake.read };
    for (const m of ["from", "select", "eq"]) q[m] = () => q;
    return q;
  },
}));
vi.mock("../_lib/department-home", () => ({ DepartmentHome: () => null }));

import DepartmentPage from "./page";

const MINE = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const open = (departmentId: string) =>
  DepartmentPage({
    params: Promise.resolve({ orgSlug: "x", departmentId }),
    searchParams: Promise.resolve({}),
  }) as Promise<React.ReactElement<{ dept: unknown; departments: unknown[]; atHome: boolean }>>;
const row = (id: string, over = {}) => ({
  data: { id, name: "Spa", kind: "other", location_id: "l1", archived_at: null, ...over },
  error: null,
});

beforeEach(() => {
  fake.home = "department";
  fake.own = { ok: true, departments: [{ id: MINE }], mainId: MINE };
  fake.read.mockReset().mockResolvedValue(row(MINE));
  fake.ws = {
    organisation: { id: "o1", slug: "x" },
    permissions: new Set(["tasks.manage"]),
    departmentIds: new Set([MINE]),
    managedDepartmentIds: new Set([MINE]),
    wholePropertyLocationIds: new Set(),
    assignedLocationIds: new Set(["l1"]),
    locations: [{ id: "l1", name: "Harbour House" }],
  };
});

describe("/departments/[id]", () => {
  it("opens the person's own department with its property", async () => {
    const page = await open(MINE);
    expect(page.props.dept).toMatchObject({ id: MINE, locationName: "Harbour House" });
    expect(page.props.atHome).toBe(false);
  });

  it("another department is not found for a department manager, without reading it", async () => {
    fake.read.mockResolvedValue(row(OTHER));
    await expect(open(OTHER)).rejects.toThrow("NOT FOUND");
    expect(fake.read).not.toHaveBeenCalled();
  });

  it("someone wider than departments still opens any department", async () => {
    fake.home = "overview";
    fake.ws.permissions = new Set(["locations.access_all"]);
    fake.read.mockResolvedValue(row(OTHER));
    expect((await open(OTHER)).props.dept).toMatchObject({ id: OTHER });
  });

  it("an address that is no department, or an unknown one, is not found", async () => {
    await expect(open("nonsense")).rejects.toThrow("NOT FOUND");
    fake.read.mockResolvedValue({ data: null, error: null });
    await expect(open(MINE)).rejects.toThrow("NOT FOUND");
  });

  it("a failed read is an error to try again, not 'not found'", async () => {
    fake.read.mockResolvedValue({ data: null, error: { code: "57014" } });
    await expect(open(MINE)).rejects.toThrow("could not be loaded");
  });

  it("stands without a switcher when the person's departments cannot be read", async () => {
    fake.own = { ok: false };
    expect((await open(MINE)).props.departments).toEqual([]);
  });
});
