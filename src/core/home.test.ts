import { beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.fn();
const answers: Record<string, { data: unknown; error: unknown }> = {};
let savedCookie: string | undefined;

function chain(table: string) {
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "is", "order", "limit"])
    c[m] = (...args: unknown[]) => {
      calls(table, m, ...args);
      return c;
    };
  c.then = (resolve: (v: unknown) => unknown) =>
    resolve(answers[table] ?? { data: [], error: null });
  return c;
}

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (n: string) =>
      savedCookie && n === "fbhub-property-org" ? { value: savedCookie } : undefined,
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (t: string) => {
      calls(t, "from");
      return chain(t);
    },
  }),
}));

const { homeFor, loadHomeDepartments, loadMenuScope, pickHomeDepartment } = await import("./home");
const { mainDepartmentId, hasDepartmentMenu, onlyHomeDepartmentId } = await import("./home-rule");

type Ws = Parameters<typeof loadHomeDepartments>[0];
type Over = {
  level?: string;
  perms?: string[];
  assigned?: string[];
  managed?: string[];
  whole?: string[];
  kinds?: string[];
  modules?: string[];
};
const ws = (o: Over = {}) =>
  ({
    organisation: { id: "org" },
    membershipId: "me",
    workspaceLevel: o.level ?? "department",
    permissions: new Set(o.perms ?? ["reports.view"]),
    enabledModules: new Set(o.modules ?? []),
    departmentIds: new Set(o.assigned ?? ["k"]),
    departmentKinds: new Set(o.kinds ?? ["kitchen"]),
    managedDepartmentIds: new Set(o.managed ?? ["k"]),
    wholePropertyLocationIds: new Set(o.whole ?? []),
    assignedLocationIds: new Set(["A", "B"]),
    locations: [
      { id: "A", name: "Oakmere", created_at: "2026-01-01" },
      { id: "B", name: "Brasserie", created_at: "2026-02-01" },
    ],
  }) as unknown as Ws;

const tables = () => calls.mock.calls.filter((c) => c[1] === "from").map((c) => c[0]);

beforeEach(() => {
  calls.mockClear();
  for (const k of Object.keys(answers)) delete answers[k];
  savedCookie = undefined;
});

describe("homeFor: the landing rule", () => {
  it.each<[string, Over, string]>([
    ["staff", { level: "staff" }, "staff"],
    [
      "staff with an access-all key stays staff",
      { level: "staff", perms: ["locations.access_all"] },
      "staff",
    ],
    ["management", { level: "management" }, "overview"],
    ["management assigned to a department", { level: "management", assigned: ["k"] }, "overview"],
    ["a department manager", {}, "department"],
    ["department level covering a whole property", { whole: ["A"] }, "overview"],
    ["department level with every property", { perms: ["locations.access_all"] }, "overview"],
    ["department level with every department", { perms: ["departments.access_all"] }, "overview"],
    ["no department at all", { assigned: [], managed: [] }, "staff"],
    ["runs one but does not work in it", { assigned: ["bar"], managed: ["k"] }, "staff"],
    ["works in one but does not run it", { assigned: ["k"], managed: [] }, "staff"],
    ["several departments", { assigned: ["k", "bar"], managed: ["bar", "k"] }, "department"],
  ])("%s", (_name, over, expected) => {
    expect(homeFor(ws(over))).toBe(expected);
  });

  it("knows the department without a read when there is only one", () => {
    expect(onlyHomeDepartmentId(ws())).toBe("k");
    expect(onlyHomeDepartmentId(ws({ assigned: ["k", "b"], managed: ["k", "b"] }))).toBeNull();
    expect(onlyHomeDepartmentId(ws({ whole: ["A"] }))).toBeNull();
  });

  it("narrows the menu for everyone it keeps off the Overview, but not for staff", () => {
    expect(hasDepartmentMenu(ws())).toBe(true);
    expect(hasDepartmentMenu(ws({ assigned: [], managed: [] }))).toBe(true);
    expect(hasDepartmentMenu(ws({ level: "staff" }))).toBe(false);
    expect(hasDepartmentMenu(ws({ level: "management" }))).toBe(false);
    expect(hasDepartmentMenu(ws({ whole: ["A"] }))).toBe(false);
  });
});

describe("mainDepartmentId", () => {
  const depts = [
    { id: "2", name: "Kitchen" },
    { id: "1", name: "Kitchen" },
    { id: "3", name: "Bar" },
  ];
  const a = (department_id: string | null, location_id: string, main = false, primary = false) => ({
    department_id,
    location_id,
    is_main_department: main,
    is_primary: primary,
  });

  it("prefers the main department at the saved property", () => {
    const rows = [a("2", "A", true, true), a("3", "B", true)];
    expect(mainDepartmentId(depts, rows, "B")).toBe("3");
  });
  it("then the main one at the home property", () => {
    const rows = [a("3", "B", true), a("2", "A", true), a("1", "A", false, true)];
    expect(mainDepartmentId(depts, rows, null)).toBe("2");
    expect(mainDepartmentId(depts, rows, "elsewhere")).toBe("2");
  });
  it("then any main one", () => {
    expect(mainDepartmentId(depts, [a("3", "B"), a("2", "B", true)], null)).toBe("2");
  });
  it("then by name, then id", () => {
    expect(mainDepartmentId(depts, [], null)).toBe("3");
    expect(mainDepartmentId(depts.slice(0, 2), [], null)).toBe("1");
  });
  it("ignores a main department that is not one of theirs (archived, or not run by them)", () => {
    expect(mainDepartmentId(depts, [a("gone", "A", true, true), a("2", "A")], "A")).toBe("3");
  });
  it("is null when there are none", () => {
    expect(mainDepartmentId([], [a("2", "A", true)], null)).toBeNull();
  });
});

describe("pickHomeDepartment (?dept=)", () => {
  const depts = [
    { id: "1", name: "Bar" },
    { id: "2", name: "Kitchen" },
  ];
  it("switches to one of their own", () => {
    expect(pickHomeDepartment(depts, "1", "2")?.id).toBe("2");
  });
  it.each([undefined, "", "someone-else", ["2"], "2'"])(
    "falls back to the main one for %j",
    (v) => {
      expect(pickHomeDepartment(depts, "1", v)?.id).toBe("1");
    },
  );
  it("is null with no departments", () => {
    expect(pickHomeDepartment([], null, "1")).toBeNull();
  });
});

describe("loadHomeDepartments", () => {
  const kitchen = { id: "k", name: "Kitchen", kind: "kitchen", location_id: "B" };
  const group = { id: "s", name: "Group events", kind: "events", location_id: null };

  it("reads departments and assignments once each, live ones only, and names the property", async () => {
    answers.departments = { data: [kitchen, group], error: null };
    answers.employee_assignments = {
      data: [
        { department_id: "s", location_id: "A", is_main_department: true, is_primary: true },
        { department_id: "k", location_id: "B", is_main_department: true, is_primary: false },
      ],
      error: null,
    };
    savedCookie = "B";
    const who = ws({ assigned: ["k", "s", "x"], managed: ["k", "s", "y"] });
    expect(await loadHomeDepartments(who)).toEqual({
      ok: true,
      departments: [
        { ...group, locationName: null },
        { ...kitchen, locationName: "Brasserie" },
      ],
      mainId: "k",
    });
    expect(tables().sort()).toEqual(["departments", "employee_assignments"]);
    expect(calls).toHaveBeenCalledWith("departments", "in", "id", ["k", "s"]);
    expect(calls).toHaveBeenCalledWith("departments", "is", "archived_at", null);
    expect(calls).toHaveBeenCalledWith("employee_assignments", "eq", "membership_id", "me");
  });

  it("opens a business-wide department where it is the main one", async () => {
    answers.departments = { data: [kitchen, group], error: null };
    answers.employee_assignments = {
      data: [{ department_id: "s", location_id: "A", is_main_department: true, is_primary: true }],
      error: null,
    };
    const r = await loadHomeDepartments(ws({ assigned: ["k", "s"], managed: ["k", "s"] }));
    expect(r).toMatchObject({ ok: true, mainId: "s" });
  });

  it.each(["departments", "employee_assignments"])("reports a failed read of %s", async (table) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    answers.departments = { data: [kitchen], error: null };
    answers[table] = { data: null, error: { code: "57014" } };
    expect(await loadHomeDepartments(ws())).toEqual({ ok: false });
  });

  it("is empty, not failed, when the only department was archived meanwhile", async () => {
    answers.departments = { data: [], error: null };
    expect(await loadHomeDepartments(ws())).toEqual({ ok: true, departments: [], mainId: null });
  });

  it("reads nothing for someone with no department to open", async () => {
    await loadHomeDepartments(ws({ managed: [] }));
    expect(calls).not.toHaveBeenCalled();
  });
});

describe("loadMenuScope", () => {
  const spa = { modules: ["spa"], perms: ["reports.view", "spa.view"], kinds: ["other"] };

  it("is null, with no read, for staff, managers and whole-property people", async () => {
    for (const o of [{ level: "staff" }, { level: "management" }, { whole: ["A"] }])
      expect(await loadMenuScope(ws({ ...spa, ...o }))).toBeNull();
    expect(calls).not.toHaveBeenCalled();
  });
  it("makes no read without the Spa module or a spa permission", async () => {
    expect(await loadMenuScope(ws({ ...spa, modules: [] }))).toEqual({
      kinds: ["other"],
      spa: false,
    });
    expect(await loadMenuScope(ws({ ...spa, perms: ["reports.view"] }))).toEqual({
      kinds: ["other"],
      spa: false,
    });
    expect(calls).not.toHaveBeenCalled();
  });
  it("finds the spa by the department linked to it, not by name or kind", async () => {
    expect(await loadMenuScope(ws(spa))).toEqual({ kinds: ["other"], spa: false });
    answers.spa_settings = { data: [{ department_id: "k" }], error: null };
    expect(await loadMenuScope(ws(spa))).toEqual({ kinds: ["other"], spa: true });
    expect(calls).toHaveBeenCalledWith("spa_settings", "in", "department_id", ["k"]);
  });
  it("leaves the spa out when the read fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    answers.spa_settings = { data: null, error: { code: "57014" } };
    expect(await loadMenuScope(ws(spa))).toMatchObject({ spa: false });
  });
});
