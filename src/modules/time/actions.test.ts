import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";

/** setBreak with the workspace, translations and Supabase client faked (gates and messages only). */
const state = vi.hoisted(() => ({
  permissions: new Set<string>(["time.manage"]),
  entry: null as Record<string, unknown> | null,
  update: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ publicEnv: { siteUrl: "https://example.test" } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("redirect"), { digest: `NEXT_REDIRECT;${url}` });
  },
  notFound: () => {
    throw Object.assign(new Error("not found"), { digest: "NEXT_NOT_FOUND" });
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/core/tenancy", async () => {
  const { ForbiddenError } = await import("@/core/permissions");
  return {
    getWorkspace: async () => ({
      organisation: { id: "org-1", slug: "acme" },
      membershipId: "me",
      permissions: state.permissions,
      enabledModules: new Set(["time_attendance"]),
    }),
    can: (ws: { permissions: Set<string> }, p: string) => ws.permissions.has(p),
    requirePermission: (ws: { permissions: Set<string> }, p: string) => {
      if (!ws.permissions.has(p)) throw new ForbiddenError(p as never);
    },
  };
});

/** A chainable query: maybeSingle() gives the entry, awaiting gives no breaks. */
function query(table: string) {
  const q: Record<string, unknown> = {
    select: () => q,
    eq: () => q,
    maybeSingle: async () => ({ data: state.entry, error: null }),
    update: (values: unknown) => {
      state.update(table, values);
      return q;
    },
    then: (resolve: (v: unknown) => unknown) =>
      resolve({ data: table === "time_entries" ? [{ id: "e1" }] : [], error: null }),
  };
  return q;
}
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ from: (table: string) => query(table) }),
}));

const { setBreak } = await import("./actions");
const ENTRY = "11111111-1111-4111-8111-111111111111";

function form(values: Record<string, string>) {
  const fd = new FormData();
  fd.set("orgSlug", "acme");
  fd.set("entryId", ENTRY);
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

beforeEach(() => {
  state.permissions = new Set(["time.manage"]);
  state.update.mockReset();
  state.entry = {
    id: ENTRY,
    membership_id: "someone",
    shift_id: null,
    clock_in_at: "2026-12-15T09:00:00Z",
    clock_out_at: "2026-12-15T17:00:00Z",
    break_minutes_override: 30,
    status: "completed",
  };
});

describe("setBreak", () => {
  it("reducing without a note is refused", async () => {
    const result = await setBreak({}, form({ minutes: "0", note: "" }));
    expect(result).toMatchObject({ status: "error", message: messages.time.errors.breakNote });
    expect(state.update).not.toHaveBeenCalled();
  });

  it("reducing with a note saves", async () => {
    const result = await setBreak({}, form({ minutes: "0", note: "Too busy for a break" }));
    expect(result).toMatchObject({ status: "success", message: messages.time.breakSaved });
    expect(state.update).toHaveBeenCalledWith("time_entries", {
      break_minutes_override: 0,
      manager_note: "Too busy for a break",
    });
  });

  it("adding needs no note", async () => {
    const result = await setBreak({}, form({ minutes: "45", note: "" }));
    expect(result).toMatchObject({ status: "success" });
    expect(state.update).toHaveBeenCalledWith("time_entries", { break_minutes_override: 45 });
  });

  it("refuses your own entry", async () => {
    state.entry = { ...state.entry!, membership_id: "me" };
    const result = await setBreak({}, form({ minutes: "45", note: "" }));
    expect(result).toMatchObject({ status: "error" });
    expect(state.update).not.toHaveBeenCalled();
  });

  it("needs time.manage", async () => {
    state.permissions = new Set(["time.clock"]);
    const result = await setBreak({}, form({ minutes: "45", note: "" }));
    expect(result).toMatchObject({ status: "error", message: messages.actions.forbidden });
    expect(state.update).not.toHaveBeenCalled();
  });
});
