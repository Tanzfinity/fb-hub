import { beforeEach, describe, expect, it, vi } from "vitest";

const jar = { set: vi.fn(), delete: vi.fn() };
const getWorkspace = vi.fn();
const listMyProperties = vi.fn();
const revalidatePath = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => jar }));
vi.mock("next/cache", () => ({ revalidatePath: (...a: unknown[]) => revalidatePath(...a) }));
vi.mock("./tenancy", () => ({ getWorkspace: (slug: string) => getWorkspace(slug) }));
vi.mock("./properties", () => ({
  listMyProperties: (ws: unknown) => listMyProperties(ws),
  propertyCookie: (id: string) => `fbhub-property-${id}`,
  propertyScopeCookie: (id: string) => `fbhub-scope-${id}`,
}));

const { setCurrentProperty } = await import("./property-actions");

const ORG = "11111111-1111-4111-8111-111111111111";
const A = "6f1c1d3e-8a3b-4c4f-9a43-2a3a3f0e1a11";
const B = "0b9b6f53-2d1e-4b7e-8d8f-6f1d2c3b4a55";

function form(propertyId: string, orgSlug = "oakmere-demo") {
  const fd = new FormData();
  fd.set("orgSlug", orgSlug);
  fd.set("propertyId", propertyId);
  return fd;
}

beforeEach(() => {
  vi.clearAllMocks();
  getWorkspace.mockResolvedValue({ organisation: { id: ORG, slug: "oakmere-demo" } });
  listMyProperties.mockResolvedValue([
    { id: A, name: "Oakmere House" },
    { id: B, name: "Brasserie" },
  ]);
});

describe("setCurrentProperty", () => {
  it("sets the scope cookie for All properties with two or more properties", async () => {
    await setCurrentProperty(form("all"));
    expect(jar.set).toHaveBeenCalledTimes(1);
    expect(jar.set).toHaveBeenCalledWith(
      `fbhub-scope-${ORG}`,
      "all",
      expect.objectContaining({ httpOnly: true, sameSite: "lax", path: "/" }),
    );
    expect(jar.delete).not.toHaveBeenCalled();
    expect(revalidatePath).toHaveBeenCalledWith("/app/oakmere-demo", "layout");
  });

  it("sets the property and clears All properties when one property is chosen", async () => {
    await setCurrentProperty(form(B));
    expect(jar.set).toHaveBeenCalledWith(`fbhub-property-${ORG}`, B, expect.any(Object));
    expect(jar.delete).toHaveBeenCalledWith(`fbhub-scope-${ORG}`);
  });

  it("ignores All properties with only one property", async () => {
    listMyProperties.mockResolvedValue([{ id: A, name: "Oakmere House" }]);
    await setCurrentProperty(form("all"));
    expect(jar.set).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("rejects an id the person cannot use and anything else", async () => {
    for (const value of ["1d1f8f6a-3c1b-4d2e-9f3a-7b6c5d4e3f21", "ALL", "<script>", ""]) {
      await setCurrentProperty(form(value));
    }
    expect(jar.set).not.toHaveBeenCalled();
    expect(jar.delete).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("rejects a malformed organisation slug before loading the workspace", async () => {
    await setCurrentProperty(form("all", "../Not a slug"));
    expect(getWorkspace).not.toHaveBeenCalled();
    expect(jar.set).not.toHaveBeenCalled();
  });
});
