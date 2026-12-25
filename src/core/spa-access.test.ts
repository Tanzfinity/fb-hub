import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "./tenancy";

const rpc = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));
vi.mock("@/lib/log", () => ({ getLogger: () => ({ error: () => {} }) }));
vi.mock("./tenancy", () => ({
  can: (ws: { permissions: Set<string> }, p: string) => ws.permissions.has(p),
}));

const { menuModules } = await import("./spa-access");

const person = (o: { permissions?: string[]; whole?: string[]; modules?: string[] } = {}) =>
  ({
    organisation: { id: "org" },
    permissions: new Set(o.permissions ?? ["spa.view"]),
    enabledModules: new Set(o.modules ?? ["spa", "rota"]),
    wholePropertyLocationIds: new Set(o.whole ?? []),
  }) as unknown as Workspace;
const spaShown = async (ws: Workspace) => (await menuModules(ws)).has("spa");

describe("the spa in the menus", () => {
  beforeEach(() => rpc.mockReset());

  it("is left out for someone whose departments run no spa", async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    const modules = await menuModules(person());
    expect([...modules]).toEqual(["rota"]);
    expect(rpc).toHaveBeenCalledWith("spa_my_locations", { p_org: "org" });
  });

  it("stays for someone who can open one property's spa, and when the check fails", async () => {
    rpc.mockResolvedValueOnce({ data: ["there"], error: null });
    expect(await spaShown(person())).toBe(true);
    rpc.mockResolvedValueOnce({ data: null, error: { code: "57014" } });
    expect(await spaShown(person())).toBe(true);
  });

  it("asks the database nothing about people with wider access, or with the module off", async () => {
    expect(await spaShown(person({ permissions: ["departments.access_all"] }))).toBe(true);
    expect(await spaShown(person({ permissions: ["locations.access_all"] }))).toBe(true);
    expect(await spaShown(person({ whole: ["here"] }))).toBe(true);
    expect(await spaShown(person({ modules: ["rota"] }))).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });
});
