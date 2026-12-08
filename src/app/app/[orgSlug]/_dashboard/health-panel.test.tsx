import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import type { Workspace } from "@/core/tenancy";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as "app" }),
  getRequestConfig: (fn: unknown) => fn,
}));

const { HealthPanel, HealthByArea } = await import("./health-panel");

/** The text a person reads (and a screen reader hears): markup with the tags taken out. */
const textOf = (html: string) => html.replace(/<[^>]*>/g, " ");

const ws = (modules: string[], permissions: string[]) =>
  ({
    organisation: { slug: "x" },
    enabledModules: new Set(modules),
    permissions: new Set(permissions),
  }) as unknown as Workspace;

describe("HealthPanel", () => {
  it("shows the title and Not calculated yet", async () => {
    const html = renderToStaticMarkup(await HealthPanel({ state: "notCalculated" }));
    expect(html).toContain("Operational Health");
    expect(html).toContain("Not calculated yet");
  });

  it("never renders a percentage: no % and no digit, in the ring or anywhere in its text", async () => {
    const html = renderToStaticMarkup(await HealthPanel({ state: "notCalculated" }));
    const ring = html.match(/<svg[\s\S]*?<\/svg>/)?.[0] ?? "";
    expect(ring).not.toBe("");
    expect(ring).not.toContain("<text");
    expect(textOf(ring)).not.toMatch(/[\d%]/);
    expect(textOf(html)).not.toMatch(/[\d%]/);
    expect(html).not.toMatch(/aria-label="[^"]*\d/);
  });

  it("draws an empty ring: the track only, no arc, no status pill and no trend", async () => {
    const html = renderToStaticMarkup(await HealthPanel({ state: "notCalculated" }));
    const ring = html.match(/<svg[\s\S]*?<\/svg>/)?.[0] ?? "";
    expect(ring.match(/<circle/g)).toHaveLength(1);
    expect(ring).not.toContain("stroke-dasharray");
    expect(html).not.toMatch(/On track|vs\. last week|↑|↓/);
  });
});

describe("HealthByArea", () => {
  const everything = ws(
    ["food_safety", "reporting", "rota", "maintenance"],
    ["reports.view", "rota.view"],
  );

  it("shows the four areas in board order with empty tracks and Not calculated yet", async () => {
    const html = renderToStaticMarkup(await HealthByArea({ ws: everything }));
    expect(html).toContain("Operational Health by Area");
    expect(html).toContain("Not calculated yet");
    const names = [...html.matchAll(/data-area="([^"]+)"/g)].map((m) => m[1]);
    expect(names).toEqual(["foodSafety", "cleaning", "staffing", "maintenance"]);
    expect(html).toContain("Food safety");
    expect(html).toContain("Cleaning");
    expect(html).toContain("Staffing");
    expect(html).toContain("Maintenance");
  });

  it("has no bar fill and no figures", async () => {
    const html = renderToStaticMarkup(await HealthByArea({ ws: everything }));
    expect(html.match(/data-track/g)).toHaveLength(4);
    expect(html).not.toContain("data-fill");
    expect(html).not.toMatch(/style="[^"]*width/);
    expect(textOf(html)).not.toMatch(/[\d%]/);
  });

  it("hides an area the person cannot see elsewhere", async () => {
    const html = renderToStaticMarkup(
      await HealthByArea({ ws: ws(["rota", "maintenance"], ["rota.view"]) }),
    );
    const names = [...html.matchAll(/data-area="([^"]+)"/g)].map((m) => m[1]);
    expect(names).toEqual(["staffing", "maintenance"]);
  });

  it("renders nothing when no area is open to the person", async () => {
    expect(await HealthByArea({ ws: ws([], []) })).toBeNull();
  });
});
