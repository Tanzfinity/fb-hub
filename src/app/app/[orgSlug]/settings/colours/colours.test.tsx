import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PALETTE_IDS } from "@/core/business-colours/palettes";
import { ForbiddenError } from "@/core/permissions";
import messages from "@/messages/en-GB.json";
import { drawn } from "@/test/drawn";

const h = vi.hoisted(() => ({
  allowed: true,
  organisation: {
    id: "org-1",
    slug: "acme",
    is_demo: false,
    app_colours: null as unknown,
  },
  demoKind: null as string | null,
  updates: [] as unknown[],
  error: null as { code: string; message: string } | null,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ publicEnv: { siteUrl: "https://example.test" } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl", async (orig) => ({
  ...(await orig<object>()),
  useTranslations: (n: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: n as "app" }),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (n: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: n as "app" }),
}));
vi.mock("next/navigation", async (orig) => ({
  ...(await orig<object>()),
  usePathname: () => "/app/acme/settings/colours",
  useRouter: () => ({ refresh() {}, push() {}, prefetch() {} }),
}));
vi.mock("@/core/tenancy", () => ({
  can: (_: unknown, key: string) => h.allowed && key === "org.manage",
  getAssignableRoles: async () => [],
  getWorkspace: async () => ({
    organisation: h.organisation,
    demoKind: h.demoKind,
    enabledModules: new Set(),
  }),
  requirePermission: (_: unknown, key: string) => {
    if (!h.allowed || key !== "org.manage") throw new ForbiddenError(key as never);
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => ({
      update: (values: unknown) => ({
        eq: async (column: string, id: string) => {
          h.updates.push([table, values, column, id]);
          return { error: h.error };
        },
      }),
    }),
  }),
}));

const { updateBusinessColours } = await import("../actions");
const { default: ColoursPage } = await import("./page");
const m = messages.settings.colours;

const send = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ orgSlug: "acme", ...fields })) fd.set(k, v);
  return updateBusinessColours({}, fd);
};
/** The page's form; the help panel before it names the same buttons. */
const page = async () => {
  const html = await drawn(
    await ColoursPage({ params: Promise.resolve({ orgSlug: "acme" }) } as never),
  );
  return html.slice(html.indexOf("<form"));
};

beforeEach(() => {
  h.allowed = true;
  h.organisation.is_demo = false;
  h.demoKind = null;
  h.organisation.app_colours = null;
  h.updates = [];
  h.error = null;
});

describe("saving colours", () => {
  it("stores a palette, own colours or nothing, for this business only", async () => {
    expect(await send({ choice: "bordo", main: "", support: "", page: "" })).toMatchObject({
      status: "success",
      message: m.saved,
    });
    await send({ choice: "own", main: "0F5C6E", support: "#f3c9a5", page: "" });
    expect(await send({ choice: "sunrise" })).toMatchObject({ message: m.savedSunrise });
    expect(h.updates).toEqual([
      ["organisations", { app_colours: { palette: "bordo" } }, "id", "org-1"],
      ["organisations", { app_colours: { main: "#0f5c6e", support: "#f3c9a5" } }, "id", "org-1"],
      ["organisations", { app_colours: null }, "id", "org-1"],
    ]);
  });

  it.each([
    [{}],
    [{ choice: "sunset" }],
    [{ choice: "own", main: "#0f5c6e" }],
    [{ choice: "own", main: "#0f5c6e", support: "red;}</style>" }],
  ])("refuses %j and stores nothing", async (fields) => {
    expect(await send(fields as Record<string, string>)).toMatchObject({
      status: "error",
      message: m.invalid,
    });
    expect(h.updates).toEqual([]);
  });

  it("refuses someone without org.manage", async () => {
    h.allowed = false;
    expect(await send({ choice: "bordo" })).toMatchObject({
      status: "error",
      message: messages.settings.errors.forbidden,
    });
    expect(h.updates).toEqual([]);
  });

  it("refuses in an example or a shared demo, Sunrise included", async () => {
    h.organisation.is_demo = true;
    for (h.demoKind of ["sample", "shared", "visitor", null])
      for (const choice of ["bordo", "sunrise"])
        expect(await send({ choice })).toMatchObject({ status: "error", message: m.demoRefused });
    expect(h.updates).toEqual([]);
  });

  it("saves them in a business's own demo", async () => {
    Object.assign(h, { demoKind: "own" }).organisation.is_demo = true;
    expect(await send({ choice: "bordo" })).toMatchObject({ status: "success" });
    expect(h.updates).toHaveLength(1);
  });

  it("says so when the database refuses", async () => {
    h.error = { code: "23514", message: "check" };
    expect(await send({ choice: "bordo" })).toMatchObject({
      status: "error",
      message: messages.settings.errors.invalid,
    });
  });
});

describe("Settings, Colours", () => {
  const checked = (html: string) =>
    [...html.matchAll(/<input[^>]*type="radio"[^>]*>/g)]
      .map((x) => x[0])
      .filter((x) => /\schecked/.test(x))
      .map((x) => /value="([^"]*)"/.exec(x)![1]);

  it("offers Sunrise, every palette and own colours, with Sunrise picked at first", async () => {
    const html = await page();
    const values = [...html.matchAll(/<input[^>]*type="radio"[^>]*value="([^"]*)"/g)];
    expect(values.map((x) => x[1])).toEqual(["sunrise", ...PALETTE_IDS, "own"]);
    expect(checked(html)).toEqual(["sunrise"]);
    expect(html).toContain(m.save);
    expect(html).not.toContain(m.back);
  });

  it("shows what is stored and the way back", async () => {
    h.organisation.app_colours = { palette: "elite-blue" };
    let html = await page();
    expect(checked(html)).toEqual(["elite-blue"]);
    expect(html).toContain(m.back);
    h.organisation.app_colours = { main: "#0f5c6e", support: "#f3c9a5" };
    html = await page();
    expect(checked(html)).toEqual(["own"]);
    expect(html).toMatch(/name="main"[^>]*value="#0f5c6e"/);
  });

  it("treats a damaged value as Sunrise", async () => {
    h.organisation.app_colours = { palette: "gone" };
    expect(checked(await page())).toEqual(["sunrise"]);
  });

  it("is a preview only in a demo", async () => {
    h.organisation.is_demo = true;
    const html = await page();
    expect(html).toContain(m.demo.replaceAll("'", "&#x27;"));
    expect(html).not.toContain(m.save);
  });

  it("can be saved in a business's own demo", async () => {
    Object.assign(h, { demoKind: "own" }).organisation.is_demo = true;
    const html = await page();
    expect(html).toContain(m.save);
    expect(html).not.toContain(m.demo.replaceAll("'", "&#x27;"));
  });

  it("is not there without org.manage", async () => {
    h.allowed = false;
    await expect(page()).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404/);
  });
});
