import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { PERMISSIONS, type PermissionKey } from "./permissions";

const rpc = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("notFound");
  },
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock("./auth", () => ({
  getSessionClaims: async () => ({ id: "u", email: "a@b.c", aal: "aal1", isAnonymous: false }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));

const { getWorkspace, isFrontline, workspaceLevel } = await import("./tenancy");
const { WORKSPACE_LEAD_PERMISSIONS, fallbackWorkspaceLevel } = await import("./workspace-level");
type Ws = Awaited<ReturnType<typeof getWorkspace>>;

const base = {
  organisation: { id: "org", slug: "acme", name: "Acme", dashboard_widgets: [] },
  membership_id: "m",
  role: { id: "r", key: "team_member", name: "Team member" },
  modules: [],
  profile: null,
  organisations: [],
  unread: 0,
  assigned_location_ids: ["loc-1"],
};

describe("WORKSPACE_LEAD_PERMISSIONS", () => {
  it("matches private.workspace_lead_permissions() in the migration", () => {
    const sql = readFileSync(
      join(process.cwd(), "supabase/migrations/20261210200300_workspace_context_levels.sql"),
      "utf8",
    );
    const body = sql.split("create or replace function private.workspace_lead_permissions()")[1];
    const list = body.slice(body.indexOf("array["), body.indexOf("]::text[]"));
    const keys = [...list.matchAll(/'([a-z_.]+)'/g)].map((m) => m[1]);
    expect(keys).toEqual([...WORKSPACE_LEAD_PERMISSIONS]);
  });

  it("are exactly the keys that stop isFrontline() calling someone frontline", () => {
    for (const key of PERMISSIONS) {
      const ws = { permissions: new Set<PermissionKey>([key]) } as unknown as Ws;
      expect(isFrontline(ws), key).toBe(!WORKSPACE_LEAD_PERMISSIONS.includes(key));
    }
  });
});

describe("getWorkspace", () => {
  it("maps departments, positions and the level from workspace_context", async () => {
    rpc.mockResolvedValueOnce({
      data: {
        ...base,
        permissions: ["tasks.manage"],
        department_ids: ["d-1", "d-2"],
        department_kinds: ["kitchen", "bar"],
        whole_property_location_ids: [],
        managed_department_ids: ["d-1"],
        job_positions: [{ id: "p-1", name: "Head Chef" }],
        workspace_level: "department",
      },
    });
    const ws = await getWorkspace("acme-1");
    expect([...ws.departmentIds]).toEqual(["d-1", "d-2"]);
    expect([...ws.departmentKinds]).toEqual(["kitchen", "bar"]);
    expect([...ws.managedDepartmentIds]).toEqual(["d-1"]);
    expect(ws.wholePropertyLocationIds.size).toBe(0);
    expect(ws.jobPositions).toEqual([{ id: "p-1", name: "Head Chef" }]);
    expect(workspaceLevel(ws)).toBe("department");
    expect([...ws.assignedLocationIds]).toEqual(["loc-1"]);
  });

  it("keeps today's two-way split when the database has no level yet", async () => {
    rpc.mockResolvedValueOnce({ data: { ...base, permissions: ["time.clock"] } });
    const staff = await getWorkspace("acme-2");
    expect(workspaceLevel(staff)).toBe("staff");
    expect(staff.departmentIds.size).toBe(0);
    expect(staff.jobPositions).toEqual([]);
    rpc.mockResolvedValueOnce({ data: { ...base, permissions: ["org.manage"] } });
    expect(workspaceLevel(await getWorkspace("acme-3"))).toBe("management");
  });

  it("ignores an unknown level", async () => {
    rpc.mockResolvedValueOnce({
      data: { ...base, permissions: [], workspace_level: "owner" },
    });
    expect(workspaceLevel(await getWorkspace("acme-4"))).toBe("staff");
  });
});

describe("fallbackWorkspaceLevel", () => {
  it("is staff exactly when isFrontline would be true", () => {
    expect(fallbackWorkspaceLevel(new Set(["time.clock", "rota.view"]))).toBe("staff");
    expect(fallbackWorkspaceLevel(new Set(["briefings.publish"]))).toBe("management");
  });
});
