import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import type { DashCtx } from "./registry";

vi.mock("server-only", () => ({}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as "app" }),
}));
vi.mock("./gates", () => ({ gates: { lastWeek: () => true } }));
vi.mock("@/core/department-limits", () => ({ workspaceCovers: () => true }));
vi.mock("@/core/property-limits", () => ({ propertyLimits: vi.fn() }));
vi.mock("@/modules/reporting/performance/load", () => ({
  loadPerformance: async () => ({ current: { total: {} }, previous: { total: {} } }),
}));
vi.mock("@/modules/reporting/performance/figures", () => ({
  cardMeasures: () => [{ key: "sickDays", unit: "days", value: () => 0 }],
  figureStates: () => ({ sickDays: "shown" }),
  performanceCan: () => ({}),
  change: () => ({ value: 0, direction: "same" }),
}));

const { LastWeekCard } = await import("./last-week-card");

describe("LastWeekCard", () => {
  it("lets a figure's change wrap in its narrow box, so it is not printed over the next", async () => {
    const ctx = {
      ws: {
        organisation: { slug: "x" },
        permissions: new Set(),
        enabledModules: new Set(),
        orgModules: new Set(),
        user: { aal: "aal1" },
      },
      scope: { properties: [] },
      today: "2026-12-27",
    } as unknown as DashCtx;
    const html = renderToStaticMarkup(await LastWeekCard({ ctx }));
    const change = /<span(?: class="([^"]*)")?><span data-badge/.exec(html);
    expect(change?.[1], html).toBeDefined();
    // Phones keep their look, so only from 768 px.
    expect(change![1]).toContain("md:[&amp;&gt;*]:whitespace-normal");
  });
});
