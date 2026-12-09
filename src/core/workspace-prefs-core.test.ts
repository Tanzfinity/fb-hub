import { describe, expect, it } from "vitest";
import {
  MAX_PREFERENCE_BYTES,
  applyPreference,
  layoutFor,
  preferenceDocSchema,
  resolveTemplate,
  surfaceSchema,
  type TemplateRow,
} from "./workspace-prefs-core";

const items = (...keys: string[]) => keys.map((key) => ({ key, label: key.toUpperCase() }));
const keysOf = (list: { key: string }[]) => list.map((i) => i.key);

describe("applyPreference", () => {
  const allowed = items("action_centre", "tasks", "clock", "briefings", "rota");

  it("keeps the allowed order when there is no preference", () => {
    expect(keysOf(applyPreference(allowed, null, []))).toEqual(keysOf(allowed));
    expect(keysOf(applyPreference(allowed, {}, []))).toEqual(keysOf(allowed));
    expect(keysOf(applyPreference(allowed, { order: [], hidden: [] }, []))).toEqual(
      keysOf(allowed),
    );
  });

  it("puts ordered keys first and keeps the rest in their original order", () => {
    const out = applyPreference(allowed, { order: ["rota", "clock"] }, []);
    expect(keysOf(out)).toEqual(["rota", "clock", "action_centre", "tasks", "briefings"]);
  });

  it("ignores unknown keys and duplicates in the order", () => {
    const out = applyPreference(allowed, { order: ["ghost", "tasks", "tasks", "nope"] }, []);
    expect(keysOf(out)).toEqual(["tasks", "action_centre", "clock", "briefings", "rota"]);
  });

  it("hides keys, but never a mandatory one", () => {
    const out = applyPreference(allowed, { hidden: ["briefings", "action_centre"] }, [
      "action_centre",
    ]);
    expect(keysOf(out)).toEqual(["action_centre", "tasks", "clock", "rota"]);
  });

  it("never shows a key that is not allowed, whatever the preference says", () => {
    const out = applyPreference(
      allowed,
      { order: ["settings", "payroll", "clock"], hidden: ["approvals"] },
      ["settings"],
    );
    expect(keysOf(out)).toEqual(["clock", "action_centre", "tasks", "briefings", "rota"]);
    expect(keysOf(out)).not.toContain("settings");
    expect(keysOf(out)).not.toContain("payroll");
  });

  it("returns the allowed items themselves, never new objects or duplicates", () => {
    const out = applyPreference(allowed, { order: ["clock", "clock"] }, []);
    expect(out[0]).toBe(allowed[2]);
    expect(new Set(keysOf(out)).size).toBe(out.length);
    for (const item of out) expect(allowed).toContain(item);
  });

  it("ignores a malformed preference instead of failing", () => {
    const bad = { order: "tasks", hidden: [1, null, "clock"] } as unknown as {
      order?: string[];
      hidden?: string[];
    };
    expect(keysOf(applyPreference(allowed, bad, []))).toEqual([
      "action_centre",
      "tasks",
      "briefings",
      "rota",
    ]);
  });

  it("does not change the input list", () => {
    const before = keysOf(allowed);
    applyPreference(allowed, { order: ["rota"], hidden: ["tasks"] }, []);
    expect(keysOf(allowed)).toEqual(before);
  });
});

describe("resolveTemplate", () => {
  const rows: TemplateRow[] = [
    { scope: "organisation", scope_key: "", doc: { order: ["a"] }, mandatory_keys: ["a"] },
    { scope: "role", scope_key: "role-1", doc: { order: ["b"] }, mandatory_keys: ["b"] },
    { scope: "role", scope_key: "role-2", doc: { order: ["x"] }, mandatory_keys: ["x"] },
    { scope: "department_kind", scope_key: "kitchen", doc: { order: ["c"] }, mandatory_keys: [] },
    { scope: "department_kind", scope_key: "bar", doc: { order: ["d"] }, mandatory_keys: ["d"] },
    { scope: "job_position", scope_key: "pos-1", doc: { order: ["e"] }, mandatory_keys: ["e"] },
  ];

  it("returns nothing when no template applies", () => {
    expect(resolveTemplate([], { roleId: "r", departmentKinds: [], jobPositionIds: [] })).toEqual({
      doc: null,
      mandatoryKeys: [],
      source: null,
    });
  });

  it("uses the most specific template and every applicable mandatory key", () => {
    const t = resolveTemplate(rows, {
      roleId: "role-1",
      departmentKinds: ["kitchen", "bar"],
      jobPositionIds: ["pos-1"],
    });
    expect(t.doc).toEqual({ order: ["e"] });
    expect(t.source).toBe("job_position");
    expect([...t.mandatoryKeys].sort()).toEqual(["a", "b", "d", "e"]);
  });

  it("falls back organisation → role → department kind", () => {
    expect(
      resolveTemplate(rows, { roleId: "role-1", departmentKinds: [], jobPositionIds: [] }).doc,
    ).toEqual({ order: ["b"] });
    expect(
      resolveTemplate(rows, { roleId: "other", departmentKinds: [], jobPositionIds: [] }).doc,
    ).toEqual({ order: ["a"] });
    // Two department kinds: the first by key ("bar" before "kitchen") is used.
    expect(
      resolveTemplate(rows, {
        roleId: "other",
        departmentKinds: ["kitchen", "bar"],
        jobPositionIds: [],
      }).doc,
    ).toEqual({ order: ["d"] });
  });

  it("ignores templates for other roles and positions", () => {
    const t = resolveTemplate(rows, {
      roleId: "role-1",
      departmentKinds: [],
      jobPositionIds: ["pos-9"],
    });
    expect(t.mandatoryKeys).not.toContain("x");
    expect(t.mandatoryKeys).not.toContain("e");
  });
});

describe("layoutFor", () => {
  const allowed = items("a", "b", "c", "d");
  const template = { doc: { order: ["c"], hidden: ["d"] }, mandatoryKeys: ["a"], source: null };

  it("uses the template when the person has no preference", () => {
    expect(keysOf(layoutFor(allowed, template, null))).toEqual(["c", "a", "b"]);
    expect(keysOf(layoutFor(allowed, template, {}))).toEqual(["c", "a", "b"]);
  });

  it("uses the person's preference instead of the template, keeping mandatory keys", () => {
    expect(keysOf(layoutFor(allowed, template, { order: ["d"], hidden: ["a", "b"] }))).toEqual([
      "d",
      "a",
      "c",
    ]);
  });
});

describe("preference validation", () => {
  it("accepts known surfaces only", () => {
    for (const s of ["dashboard", "phone_tabs", "shortcuts", "landing", "page:rota/me"]) {
      expect(surfaceSchema.safeParse(s).success).toBe(true);
    }
    for (const s of ["", "Dashboard", "page:", "page:../x", "settings", "page:A"]) {
      expect(surfaceSchema.safeParse(s).success).toBe(false);
    }
  });

  it("accepts order/hidden lists of keys and rejects anything larger than the limit", () => {
    expect(preferenceDocSchema.safeParse({ order: ["a", "b"], hidden: ["c"] }).success).toBe(true);
    expect(preferenceDocSchema.safeParse({ order: ["Bad Key"] }).success).toBe(false);
    expect(preferenceDocSchema.safeParse({ permissions: ["org.manage"] }).success).toBe(false);
    const big = {
      values: Object.fromEntries(
        Array.from({ length: Math.ceil(MAX_PREFERENCE_BYTES / 500) + 1 }, (_, i) => [
          `k${i}`,
          "x".repeat(500),
        ]),
      ),
    };
    expect(preferenceDocSchema.safeParse(big).success).toBe(false);
  });

  it("allows at most 50 view options in values, however small", () => {
    const values = (n: number) =>
      Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, 0]));
    expect(preferenceDocSchema.safeParse({ values: values(50) }).success).toBe(true);
    expect(preferenceDocSchema.safeParse({ values: values(51) }).success).toBe(false);
  });
});
