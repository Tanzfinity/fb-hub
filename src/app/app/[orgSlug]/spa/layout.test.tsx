import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
const modules = new Set(["spa"]);
vi.mock("server-only", () => ({}));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("@/lib/log", () => ({ getLogger: () => ({ error: () => {} }) }));
vi.mock("@/core/tenancy", () => ({
  can: () => false,
  getWorkspace: async () => ({ organisation: { id: "org" }, enabledModules: modules }),
}));
vi.mock("@/core/properties", () => ({
  getCurrentProperty: async () => ({ current: { id: "here", name: "Hotel A" } }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));
vi.mock("@/components/app-shell/page-header", () => ({
  PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}));

import SpaLayout from "./layout";

async function render() {
  const node = await SpaLayout({
    children: <p>the page</p>,
    params: Promise.resolve({ orgSlug: "a" }),
  } as Parameters<typeof SpaLayout>[0]);
  return renderToStaticMarkup(<>{node}</>);
}

describe("spa layout", () => {
  beforeEach(() => rpc.mockReset());

  it("says the spa is closed instead of showing an empty page", async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    const html = await render();
    expect(rpc).toHaveBeenCalledWith("spa_my_locations", { p_org: "org" });
    expect(html).toContain("closedTitle");
    expect(html).not.toContain("the page");
  });

  it("adds nothing for someone who can open this spa", async () => {
    rpc.mockResolvedValue({ data: ["here"], error: null });
    expect(await render()).toBe("<p>the page</p>");
  });

  it("keeps the page, with a notice, when only another property's spa is open", async () => {
    rpc.mockResolvedValue({ data: ["there"], error: null });
    const html = await render();
    expect(html).toContain("closedHere");
    expect(html).toContain("the page");
  });

  it("says so when the check fails", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "57014" } });
    const html = await render();
    expect(html).toContain("checkFailed");
    expect(html).toContain("the page");
  });
});
