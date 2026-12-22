import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "@/core/tenancy";

vi.mock("server-only", () => ({}));
const db = vi.hoisted(() => ({
  calls: 0,
  answer: { data: null as unknown, error: null as { code: string } | null },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async () => {
      db.calls += 1;
      return db.answer;
    },
  }),
}));
vi.mock("@/lib/log", () => ({ getLogger: () => ({ error: () => {} }) }));
vi.mock("@/core/tenancy", () => ({
  can: (ws: Workspace, key: never) => ws.permissions.has(key),
}));
const { setupAccess } = await import("./setup");

const who = (keys: string[], whole: string[] = []) =>
  ({
    organisation: { id: "org" },
    permissions: new Set(["food_safety.manage", ...keys]),
    assignedLocationIds: new Set(["A"]),
    wholePropertyLocationIds: new Set(whole),
  }) as unknown as Workspace;

describe("setupAccess", () => {
  beforeEach(() => {
    db.calls = 0;
    db.answer = { data: [], error: null };
  });

  it("asks nothing for people who cover the whole property or business", async () => {
    for (const ws of [
      who(["locations.access_all"]),
      who(["departments.access_all"]),
      who([], ["A"]),
    ]) {
      expect(await setupAccess(ws, "A")).toEqual({ allowed: true, note: null });
      expect(await setupAccess(ws, null)).toEqual({ allowed: true, note: null });
    }
    expect(db.calls).toBe(0);
  });

  it("follows the kitchen at that property, and any property for suppliers", async () => {
    db.answer.data = [
      { location_id: "A", prep: false, eighty_six: true },
      { location_id: "B", prep: true, eighty_six: true },
    ];
    expect(await setupAccess(who([]), "A")).toEqual({ allowed: false, note: "kitchen" });
    expect(await setupAccess(who([]), "B")).toEqual({ allowed: true, note: null });
    expect(await setupAccess(who([]), null)).toEqual({ allowed: true, note: null });
  });

  it("says when the check failed instead of guessing", async () => {
    db.answer = { data: null, error: { code: "57014" } };
    expect(await setupAccess(who([]), "A")).toEqual({ allowed: false, note: "failed" });
  });

  it("gives no note to people without the permission, and asks nothing", async () => {
    const ws = { ...who([]), permissions: new Set() } as unknown as Workspace;
    expect(await setupAccess(ws, "A")).toEqual({ allowed: false, note: null });
    expect(db.calls).toBe(0);
  });
});
