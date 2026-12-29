import { describe, expect, it, vi } from "vitest";
import { ForbiddenError } from "@/core/permissions";

/** Someone without access is told so, as on other pages, not that the page does not exist (walk N12). */
vi.mock("@/lib/env", () => ({ publicEnv: { siteUrl: "https://example.test" } }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: vi.fn(),
  useRouter: vi.fn(),
}));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (k: string) => k }));
vi.mock("@/core/tenancy", async () => {
  const { ForbiddenError: Refused } = await import("@/core/permissions");
  return {
    getWorkspace: async () => ({
      organisation: { id: "o", slug: "oak" },
      permissions: new Set(["allergens.view"]),
      enabledModules: new Set(["allergens"]),
    }),
    can: (ws: { permissions: Set<string> }, p: string) => ws.permissions.has(p),
    requireModule: () => {},
    requirePermission: (ws: { permissions: Set<string> }, p: string) => {
      if (!ws.permissions.has(p)) throw new Refused(p as never);
    },
  };
});

const pages = {
  dishes: () => import("./dishes/page"),
  menus: () => import("./menus/page"),
  ingredients: () => import("./ingredients/page"),
  suppliers: () => import("./suppliers/page"),
  "one ingredient": () => import("./ingredients/[ingredientId]/page"),
};

describe("allergen pages for managers", () => {
  it.each(Object.entries(pages))("%s says there is no access", async (_, load) => {
    const { default: Page } = (await load()) as unknown as { default: (p: object) => unknown };
    await expect(
      (async () =>
        Page({
          params: Promise.resolve({
            orgSlug: "oak",
            ingredientId: "2b0d7b3d-8c7a-4d6d-9d57-6f0f7f3b9a11",
          }),
          searchParams: Promise.resolve({}),
        }))(),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});
