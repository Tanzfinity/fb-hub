import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "./tenancy";

const state = vi.hoisted(() => ({
  pref: { data: null as unknown, error: null as unknown },
  templates: { data: [] as unknown[], error: null as unknown },
  filters: [] as [string, string, unknown][],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      const q = {
        select: () => q,
        eq: (col: string, v: unknown) => {
          state.filters.push([table, col, v]);
          return q;
        },
        order: () => q,
        maybeSingle: async () => state.pref,
        then: (resolve: (v: unknown) => void) => resolve(state.templates),
      };
      return q;
    },
  }),
}));

const { getLayout, getPreference, getTemplate } = await import("./workspace-prefs");

const ws = {
  organisation: { id: "org-1" },
  membershipId: "mem-1",
  role: { id: "role-1" },
  departmentKinds: new Set(["kitchen"]),
  jobPositions: [{ id: "pos-1", name: "Head Chef" }],
} as unknown as Workspace;
const items = ["a", "b", "c", "d"].map((key) => ({ key }));

beforeEach(() => {
  state.pref = { data: null, error: null };
  state.templates = { data: [], error: null };
  state.filters = [];
});

describe("getPreference", () => {
  it("reads only the person's own row and returns a valid document", async () => {
    state.pref = { data: { doc: { order: ["b"] } }, error: null };
    expect(await getPreference(ws, "dashboard")).toEqual({ order: ["b"] });
    expect(state.filters).toContainEqual(["member_preferences", "membership_id", "mem-1"]);
  });

  it("returns null for a stored document that is no longer valid, or on an error", async () => {
    state.pref = { data: { doc: { order: "b" } }, error: null };
    expect(await getPreference(ws, "dashboard")).toBeNull();
    state.pref = { data: null, error: { code: "42P01" } };
    expect(await getPreference(ws, "dashboard")).toBeNull();
  });
});

describe("getTemplate and getLayout", () => {
  it("resolves the business's templates for this person", async () => {
    state.templates = {
      data: [
        { scope: "organisation", scope_key: "", doc: { order: ["d"] }, mandatory_keys: ["a"] },
        {
          scope: "department_kind",
          scope_key: "kitchen",
          doc: { order: ["c"] },
          mandatory_keys: [],
        },
        { scope: "job_position", scope_key: "pos-2", doc: { order: ["b"] }, mandatory_keys: ["b"] },
      ],
      error: null,
    };
    const t = await getTemplate(ws, "dashboard");
    expect(t).toEqual({ doc: { order: ["c"] }, mandatoryKeys: ["a"], source: "department_kind" });
    expect(state.filters).toContainEqual(["workspace_templates", "organisation_id", "org-1"]);
  });

  it("applies the preference over the template, keeping mandatory keys", async () => {
    state.templates = {
      data: [
        { scope: "organisation", scope_key: "", doc: { hidden: ["c"] }, mandatory_keys: ["a"] },
      ],
      error: null,
    };
    state.pref = { data: { doc: { order: ["d"], hidden: ["a"] } }, error: null };
    expect((await getLayout(ws, "dashboard", items)).map((i) => i.key)).toEqual([
      "d",
      "a",
      "b",
      "c",
    ]);
  });

  it("falls back to the allowed order when templates cannot be read", async () => {
    state.templates = { data: [], error: { code: "42P01" } };
    expect((await getLayout(ws, "dashboard", items)).map((i) => i.key)).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
  });
});
