import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";

const state = vi.hoisted(() => ({
  permissions: new Set<string>(["checklists.complete"]),
  insertResult: { data: null as unknown, error: null as unknown },
  existing: { data: null as unknown, error: null as unknown },
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/core/tenancy", async () => {
  const { ForbiddenError } = await import("@/core/permissions");
  return {
    getWorkspace: async () => ({
      organisation: { id: "org-1", slug: "acme" },
      permissions: state.permissions,
      enabledModules: new Set(["daily_operations"]),
    }),
    requirePermission: (ws: { permissions: Set<string> }, p: string) => {
      if (!ws.permissions.has(p)) throw new ForbiddenError(p as never);
    },
  };
});
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => ({
      insert: () => ({ select: () => ({ single: async () => state.insertResult }) }),
      select: () => ({
        eq: () => ({ eq: () => ({ maybeSingle: async () => state.existing }) }),
      }),
    }),
  }),
}));

const { recordResponse } = await import("./actions");

const input = {
  orgSlug: "acme",
  runId: "11111111-1111-4111-8111-111111111111",
  itemId: "22222222-2222-4222-8222-222222222222",
  clientId: "33333333-3333-4333-8333-333333333333",
  valueNumber: 9,
  respondedAt: "2026-12-21T09:00:00.000Z",
};

beforeEach(() => {
  state.permissions = new Set(["checklists.complete"]);
  state.existing = { data: null, error: null };
});

describe("recordResponse", () => {
  it("a replayed duplicate keeps its out-of-range flag", async () => {
    state.insertResult = { data: null, error: { code: "23505", message: "dup" } };
    state.existing = { data: { is_out_of_range: true }, error: null };
    expect(await recordResponse(input)).toEqual({ ok: true, outOfRange: true });
  });

  it("a timeout is kept for retry", async () => {
    state.insertResult = { data: null, error: { code: "57014", message: "timeout" } };
    expect(await recordResponse(input)).toMatchObject({ ok: false, retry: true });
  });

  it("a refusal from the database is not retried", async () => {
    state.insertResult = { data: null, error: { code: "P0001", message: "Run is closed" } };
    expect(await recordResponse(input)).toEqual({ ok: false, error: "Run is closed" });
  });

  it.each(["42501", "22P02", "23503", "23514"])(
    "%s never changes, so it doesn't hold up the answers behind it",
    async (code) => {
      state.insertResult = { data: null, error: { code, message: "policy" } };
      const r = await recordResponse(input);
      expect(r.ok).toBe(false);
      expect(r).not.toHaveProperty("retry");
    },
  );

  it("missing permission is not retried", async () => {
    state.permissions = new Set();
    const r = await recordResponse(input);
    expect(r.ok).toBe(false);
    expect("retry" in r && r.retry).toBeFalsy();
  });
});
