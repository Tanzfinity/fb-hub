import { expect, it, vi } from "vitest";
import type { Workspace } from "@/core/tenancy";

const order: string[] = [];
vi.mock("server-only", () => ({}));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (k: string) => k }));
vi.mock("@/core/tenancy", () => ({ getWorkspace: vi.fn() }));
vi.mock("./nav-items", () => ({ buildNavItems: async () => [] }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(),
  afterOtherCalls: async () => void order.push("the light reads"),
}));
vi.mock("@/components/action-centre/action-list", () => ({
  actionDetail: () => "",
  getActionItems: async () => (order.push("the heavy list"), []),
  getActionItemsOnce: vi.fn(),
}));

const { needsOfPage } = await import("./needs-server");

it("a page's light reads go before the heavy list, which the header shares", async () => {
  const ws = { organisation: { id: "o", slug: "x" }, membershipId: null } as unknown as Workspace;
  expect(await needsOfPage(ws)).toMatchObject({ ok: true, items: [] });
  expect(order).toEqual(["the light reads", "the heavy list"]);
});
