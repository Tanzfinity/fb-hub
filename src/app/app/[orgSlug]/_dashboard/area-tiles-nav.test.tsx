import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { buildNavFixture, NAV_FIXTURES } from "@/components/app-shell/test-nav-model";
import type { NavModel } from "@/components/app-shell/nav-model";
import type { DashCtx } from "./registry";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as "app" }),
  getRequestConfig: (fn: unknown) => fn,
}));
let model: NavModel = buildNavFixture(NAV_FIXTURES["(a) everything on, owner"]);
vi.mock("@/components/app-shell/nav-items", () => ({ buildNav: vi.fn(async () => model) }));

const { AreaTilesNav } = await import("./area-tiles-nav");
const ctx = {} as DashCtx;

describe("AreaTilesNav", () => {
  it("shows Rooms, F&B, People and Safety as links to each group's first page, no figures", async () => {
    model = buildNavFixture(NAV_FIXTURES["(a) everything on, owner"]);
    const html = renderToStaticMarkup(await AreaTilesNav({ ctx }));
    expect(html).toMatch(/^<nav aria-label="Areas">/);
    const labels = [...html.matchAll(/<\/span>([^<]+)<\/a>/g)].map((m) => m[1]);
    expect(labels).toEqual(["Rooms", "F&amp;B", "People", "Safety"]);
    for (const key of ["rooms", "fnb", "people", "safety"]) {
      // The Rooms tile falls back to Maintenance where Housekeeping is off.
      const entry = (model.entries.find((e) => e.key === key) ??
        model.entries.find((e) => key === "rooms" && e.key === "maintenance"))!;
      const href =
        entry.kind === "link" ? entry.item.href : entry.kind === "group" ? entry.items[0].href : "";
      expect(html).toMatch(new RegExp(`data-tile="${key}"><a[^>]* href="${href}"`));
    }
    expect(html).not.toMatch(/data-slot="stat-value"/);
  });

  it("draws glass tiles: frosted, with the icon on a solid turquoise disc (option B)", async () => {
    model = buildNavFixture(NAV_FIXTURES["(a) everything on, owner"]);
    const html = renderToStaticMarkup(await AreaTilesNav({ ctx }));
    const links = html.match(/<a[^>]*>/g) ?? [];
    expect(links).toHaveLength(4);
    for (const a of links) {
      expect(a).toContain("backdrop-blur");
      expect(a).not.toContain("bg-surface");
    }
    const discs =
      html.match(/<span aria-hidden="true" class="[^"]*bg-accent[^"]*rounded-full/g) ?? [];
    expect(discs).toHaveLength(4);
  });

  it("renders nothing when the menu has none of the four groups", async () => {
    model = { pinned: [], entries: [], singles: [], footer: [] };
    expect(await AreaTilesNav({ ctx })).toBeNull();
  });
});
