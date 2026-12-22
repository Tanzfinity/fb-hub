import { beforeEach, describe, expect, it, vi } from "vitest";

// Every query the code makes is recorded; a test that expects none fails if one is made.
const from = vi.fn();
const rows: { data: unknown; error: unknown } = { data: [], error: null };

function chain() {
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "order", "limit"]) c[m] = () => c;
  c.then = (resolve: (v: unknown) => unknown) => resolve(rows);
  return c;
}

vi.mock("server-only", () => ({}));
const cookie: { value?: string } = {};
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (n: string) =>
      cookie.value && n.startsWith("fbhub-scope-") ? { value: cookie.value } : undefined,
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (t: string) => {
      from(t);
      return chain();
    },
  }),
}));

const { getPropertyScope, listMyProperties } = await import("./properties");
const { hasAcceptedAcceptableUseIn } = await import("./legal");
const { LEGAL_VERSION } = await import("@/legal/version");

const A = {
  id: "6f1c1d3e-8a3b-4c4f-9a43-2a3a3f0e1a11",
  name: "Oakmere House",
  created_at: "2026-01-01",
};
const B = {
  id: "0b9b6f53-2d1e-4b7e-8d8f-6f1d2c3b4a55",
  name: "Brasserie",
  created_at: "2026-02-01",
};

type Ws = Parameters<typeof listMyProperties>[0];
function ws(over: Record<string, unknown>): Ws {
  return {
    user: { id: "u1", isAnonymous: false },
    organisation: { id: "org-1" },
    permissions: new Set<string>(),
    assignedLocationIds: new Set<string>([A.id]),
    locations: null,
    acceptedAupVersions: null,
    ...over,
  } as unknown as Ws;
}

beforeEach(() => {
  cookie.value = undefined;
  from.mockClear();
  rows.data = [];
  rows.error = null;
});

describe("listMyProperties with the workspace's locations", () => {
  it("makes no query and offers only the assigned properties", async () => {
    const result = await listMyProperties(ws({ locations: [A, B] }));
    expect(result).toEqual([A]);
    expect(from).not.toHaveBeenCalled();
  });

  it("offers every property with locations.access_all, without a query", async () => {
    const result = await listMyProperties(
      ws({ locations: [A, B], permissions: new Set(["locations.access_all"]) }),
    );
    expect(result).toEqual([A, B]);
    expect(from).not.toHaveBeenCalled();
  });

  it("queries the locations table when the database has not sent them", async () => {
    rows.data = [A, B];
    const result = await listMyProperties(ws({ locations: null }));
    expect(from).toHaveBeenCalledWith("locations");
    expect(result).toEqual([A]);
  });
});

describe("hasAcceptedAcceptableUseIn", () => {
  it("is true when the workspace holds the current version, with no query", async () => {
    const ok = await hasAcceptedAcceptableUseIn(
      ws({ acceptedAupVersions: new Set(["0.9", LEGAL_VERSION]) }),
    );
    expect(ok).toBe(true);
    expect(from).not.toHaveBeenCalled();
  });

  it("is false when only an older version was accepted, with no query", async () => {
    const ok = await hasAcceptedAcceptableUseIn(ws({ acceptedAupVersions: new Set(["0.9"]) }));
    expect(ok).toBe(false);
    expect(from).not.toHaveBeenCalled();
  });

  it("falls back to the query when the database has not sent the versions", async () => {
    rows.data = [{ id: "x" }];
    const ok = await hasAcceptedAcceptableUseIn(ws({ acceptedAupVersions: null }));
    expect(from).toHaveBeenCalledWith("legal_acceptances");
    expect(ok).toBe(true);
  });

  it("never asks a demo (anonymous) session, and makes no query", async () => {
    const ok = await hasAcceptedAcceptableUseIn(
      ws({ user: { id: "u1", isAnonymous: true }, acceptedAupVersions: new Set() }),
    );
    expect(ok).toBe(true);
    expect(from).not.toHaveBeenCalled();
  });
});

describe("getPropertyScope with an old 'All properties' choice", () => {
  const both = { locations: [A, B], assignedLocationIds: new Set([A.id, B.id]) };
  const level = (workspaceLevel: string) => ({
    ...both,
    workspaceLevel,
    departmentIds: new Set(["d"]),
    managedDepartmentIds: new Set(["d"]),
    wholePropertyLocationIds: new Set<string>(),
  });

  it("still applies to managers, never to someone limited to their departments", async () => {
    cookie.value = "all";
    expect((await getPropertyScope(ws(level("management")))).mode).toBe("all");
    expect((await getPropertyScope(ws(level("department")))).mode).toBe("one");
  });
});
