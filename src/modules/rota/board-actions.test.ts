import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";

/**
 * The rota checks that only read (the first look in "Review and save" and in
 * "Publish") must not refresh the page: a refresh makes the server re-render
 * the whole workspace in the same response, which kept the dialog on
 * "Checking the rota…" for more than 10 seconds on the free database.
 */
const revalidatePath = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/core/tenancy", () => ({
  getWorkspace: async () => ({
    organisation: { id: "00000000-0000-4000-8000-000000000001", slug: "acme" },
    permissions: new Set(["rota.manage"]),
    enabledModules: new Set(["rota"]),
  }),
  requirePermission: () => {},
  can: () => false,
}));

/** Any query chain resolves to no rows; rpc calls return nothing. */
function query(): unknown {
  const result = { data: [], error: null };
  const handler: ProxyHandler<object> = {
    get: (_t, prop) => {
      if (prop === "then")
        return (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) =>
          Promise.resolve(result).then(ok, ko);
      if (prop === "maybeSingle" || prop === "single")
        return () => Promise.resolve({ data: null, error: null });
      return () => proxy;
    },
  };
  const proxy: object = new Proxy({}, handler);
  return proxy;
}
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => query(),
    rpc: () => Promise.resolve({ data: [], error: null }),
  }),
}));

const { reviewRotaChanges, publishRotaWeek } = await import("./board-actions");

const base = {
  orgSlug: "acme",
  locationId: "00000000-0000-4000-8000-000000000002",
  week: "2030-06-03",
};
const dayOff = {
  op: "day_off" as const,
  membership_id: "00000000-0000-4000-8000-000000000003",
  day: "2030-06-04",
  off: true,
};

beforeEach(() => revalidatePath.mockClear());

describe("rota checks that only read", () => {
  it("the first check in Review and save does not refresh the page", async () => {
    const r = await reviewRotaChanges({ ...base, changes: [dayOff], save: false });
    expect(r.status).toBe("success");
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("the first check in Publish does not refresh the page", async () => {
    const r = await publishRotaWeek({ ...base, confirmed: false });
    expect(r.status).toBe("success");
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("rota saves", () => {
  // The board refreshes itself in the background after a save (router.refresh), so the
  // save's own response must not also carry a re-render of the whole workspace.
  it("Save changes does not refresh the page in its own response", async () => {
    const r = await reviewRotaChanges({ ...base, changes: [dayOff], save: true });
    expect(r.status).toBe("success");
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("Publish does not refresh the page in its own response", async () => {
    const r = await publishRotaWeek({ ...base, confirmed: true });
    expect(r.status).toBe("success");
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
