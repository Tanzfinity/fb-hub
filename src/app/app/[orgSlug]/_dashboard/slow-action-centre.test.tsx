import type { ReactNode } from "react";
import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { drawn } from "@/test/drawn";

/**
 * The Overview while the Action Centre never answers (22/12/2026: 14 to 35 seconds live). The
 * real page, grid and cards are drawn with every other read answered: everything that does not
 * show Action Centre items must be there, and nothing may claim a number or "all clear".
 * If this fails, something awaits the items above its own Suspense boundary (open-items.tsx).
 */
const h = vi.hoisted(() => ({
  items: (() => new Promise(() => {})) as () => Promise<unknown>,
  reads: 0,
}));

vi.mock("server-only", () => ({}));
vi.mock("next-intl", async (orig) => ({
  ...(await orig<object>()),
  useTranslations: (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as "app" }),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as "app" }),
  getRequestConfig: (fn: unknown) => fn,
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/navigation", async (orig) => ({
  ...(await orig<object>()),
  useRouter: () => ({ refresh() {}, push() {}, prefetch() {} }),
  usePathname: () => "/app/x",
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({}),
  afterOtherCalls: async () => {},
}));
vi.mock("@/components/action-centre/action-list", async (orig) => ({
  ...(await orig<object>()),
  getActionItems: () => {
    h.reads++;
    return h.items();
  },
}));
const property = { id: "p1", name: "Oakmere House" };
const org = { id: "org", slug: "x", name: "Oakmere", dashboard_widgets: [] };
vi.mock("@/core/tenancy", async (orig) => {
  const { MODULE_KEYS } = await import("@/core/modules");
  const { PERMISSIONS } = await import("@/core/permissions");
  return {
    ...(await orig<object>()),
    getWorkspace: async () => ({
      user: { id: "u", email: "a@b.c", fullName: "Priya Shah", aal: "aal1", isAnonymous: false },
      organisation: org,
      membershipId: "m",
      role: { id: "r", key: "owner", name: "Owner" },
      permissions: new Set(PERMISSIONS),
      enabledModules: new Set(MODULE_KEYS),
      orgModules: new Set(MODULE_KEYS),
      grantedModules: new Set(MODULE_KEYS),
      organisations: [],
      unreadCount: 0,
      workspaceLevel: "management",
      assignedLocationIds: [],
      departmentIds: new Set(),
      managedDepartmentIds: new Set(),
      wholePropertyLocationIds: new Set(),
    }),
  };
});
vi.mock("@/core/properties", async (orig) => ({
  ...(await orig<object>()),
  getPropertyScope: async () => ({
    mode: "one",
    current: property,
    properties: [property],
    locationIds: ["p1"],
  }),
}));
vi.mock("@/core/workspace-prefs", async (orig) => ({
  ...(await orig<object>()),
  getTemplate: async () => ({ doc: null, mandatoryKeys: [], source: null }),
  getPreference: async () => null,
}));
vi.mock("./header-background", () => ({
  loadHeaderBackground: async () => ({ selected: "aurora", photoUrl: null }),
}));
vi.mock("./background-picker", () => ({ BackgroundPicker: () => null }));
vi.mock("@/components/workspace/customise-board", () => ({
  CustomiseBoard: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
// Cards that never touch the items and need a database of their own.
vi.mock("./more-for-today", () => ({ MoreForToday: () => <h2>More for today</h2> }));
vi.mock("./last-week-card", () => ({ LastWeekCard: () => <h2>Last week</h2> }));
vi.mock("./calendar-card", () => ({ CalendarCard: () => <h2>Calendar</h2> }));
vi.mock("./your-areas", () => ({ YourAreas: () => <h2>Your areas</h2> }));
vi.mock("./data", async (orig) => {
  const failed = async () => ({ data: null, error: "failed" });
  const real = await orig<Record<string, unknown>>();
  const loaders = Object.keys(real).filter((k) => k.startsWith("load"));
  return {
    ...real,
    ...Object.fromEntries(loaders.map((k) => [k, failed])),
    loadApprovals: async () => ({ data: 7, error: null }),
    loadChecksToday: async () => ({ data: [], error: null }),
  };
});

const { default: Page } = await import("./../page");
const draw = async (stopAfterMs?: number) =>
  drawn(
    await Page({
      params: Promise.resolve({ orgSlug: "x" }),
      searchParams: Promise.resolve({}),
    } as never),
    stopAfterMs,
  );
const part = (html: string, from: string, to?: string) => {
  const start = html.indexOf(from);
  expect(start, from).toBeGreaterThan(-1);
  return html.slice(start, to ? html.indexOf(to, start) : undefined);
};
const item = {
  kind: "task_overdue",
  severity: 1,
  title: "Fix the oven",
  detail: "",
  due_at: null,
  link: "/tasks/1",
  ref_id: "1",
  location_id: null,
  owner_name: null,
  snoozed_until: null,
  escalated: false,
};

beforeEach(() => {
  h.reads = 0;
  h.items = () => new Promise(() => {});
});

describe("the Overview while the Action Centre is slow", () => {
  it("shows the greeting, buttons and every other card without it", async () => {
    const html = await draw(500);
    expect(html).toMatch(/Good (morning|afternoon|evening), Priya\./);
    const hero = part(html, "data-overview-hero");
    expect(hero).toContain('href="/app/x/assistant"');
    expect(hero).toContain("Coming up today");
    for (const title of [
      "Operational Health",
      "Key Priorities",
      "Covers Forecast",
      "Open items",
      "Calendar",
      "More for today",
    ])
      expect(html, title).toContain(title);
    const phone = part(html, "data-manager-phone-today");
    expect(phone).toContain("Checks done");
    expect(phone).toContain("7 approvals waiting");
    expect(phone).toContain("Report an issue");
    // Only the three known parts wait, each saying so, beside the screen reader line.
    expect(html.match(/data-checking/g)).toHaveLength(6);
    // No whole card is still a bare loading shape.
    expect(html).not.toMatch(/animate-pulse w-full rounded-lg/);
  });

  it("never shows a number, 'nothing' or an error while it waits", async () => {
    const html = await draw(500);
    expect(html).not.toMatch(/\d+ (items?|actions?) needs? /);
    expect(html).not.toMatch(/Nothing needs/);
    // Approvals are known, but the summary they are part of is not said in halves.
    expect(part(html, "data-overview-hero", "Coming up today")).not.toContain("approvals");
    expect(html).not.toContain("The Action Centre couldn");
  });

  it("fills in from one shared list, and tells screen readers the count", async () => {
    h.items = async () => [item];
    const html = await draw();
    expect(html).not.toContain("data-checking");
    expect(part(html, 'role="status"', "</div>")).toContain("1 item needs you now.");
    expect(html).toContain("1 action needs your attention");
    expect(part(html, "data-manager-phone-today")).toContain("Fix the oven");
  });

  it("says it could not be loaded, once to screen readers", async () => {
    h.items = async () => null;
    const html = await draw();
    expect(html).not.toMatch(/Nothing needs|\d+ items? needs?/);
    const failed = "The Action Centre couldn&#x27;t be loaded just now";
    // The status line, Key Priorities, Open items and the phone list.
    expect(html.split(failed)).toHaveLength(5);
    expect(html.match(/role="status"[^>]*>[^<]*The Action Centre/g)).toHaveLength(1);
  });
});
