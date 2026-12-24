import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  answer: {} as { data: unknown; error: unknown },
}));
vi.mock("server-only", () => ({}));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (k: string) => k }));
vi.mock("@/core/tenancy", () => ({
  getWorkspace: async () => ({
    organisation: { id: "org", slug: "x" },
    membershipId: "me",
  }),
}));
// The real loader, so the tests below see exactly how often the database is asked.
vi.mock("@/components/action-centre/action-list", async (original) => ({
  ...(await original<typeof import("@/components/action-centre/action-list")>()),
  actionDetail: (r: { detail: string }) => r.detail,
}));
vi.mock("@/components/app-shell/nav-items", () => ({
  buildNavItems: async () =>
    ["", "/tasks", "/requests"].map((p) => ({ href: `/app/x${p}`, label: p, icon: "tasks" })),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    // Their own two open leave requests.
    from: () => {
      const q = { select: () => q, eq: () => q, in: async () => ({ count: 2, error: null }) };
      return q;
    },
    rpc: (name: string) => {
      h.rpc(name);
      const c: Record<string, unknown> = {};
      for (const m of ["order", "range"]) c[m] = () => c;
      c.then = (resolve: (v: unknown) => unknown) => resolve(h.answer);
      return c;
    },
  }),
}));

const { GET } = await import("./route");
const call = () =>
  GET(new Request("https://hub.test"), { params: Promise.resolve({ orgSlug: "x" }) });

beforeEach(() => h.rpc.mockClear());

describe("GET /app/[orgSlug]/needs", () => {
  it("gives items with full addresses and counts, from one Action Centre read", async () => {
    h.answer = {
      data: [{ kind: "task_overdue", ref_id: "1", title: "T", detail: "d", link: "/tasks/1" }],
      error: null,
    };
    const res = await call();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toMatchObject({
      ok: true,
      items: [{ link: "/app/x/tasks/1", detail: "d" }],
      counts: { "/app/x/tasks": 1, "/app/x/requests": 2 },
    });
    expect(h.rpc).toHaveBeenCalledTimes(1);
  });
  it("answers 503 on a timeout, without a second try", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.answer = { data: null, error: { code: "57014", message: "timeout" } };
    const res = await call();
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ ok: false, readAt: expect.any(Number) });
    expect(h.rpc).toHaveBeenCalledTimes(1);
  });
});
