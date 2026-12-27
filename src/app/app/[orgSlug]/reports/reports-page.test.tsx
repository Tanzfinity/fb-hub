import { createTranslator } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { drawn } from "@/test/drawn";

/** The real Reports page (design 2026-12-23, sections 6 and 7) with its reads answered here. */
const h = vi.hoisted(() => ({
  perms: null as string[] | null,
  modules: null as string[] | null,
  ownOnly: false,
  aal: "aal1",
}));
const none = { data: null, error: "hidden" };
const ok = (data: unknown) => ({ data, error: null });
vi.mock("server-only", () => ({}));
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
  useRouter: () => ({ refresh() {}, push() {}, prefetch() {} }),
  usePathname: () => "/app/x/reports",
}));
vi.mock("@/lib/supabase/server", async () => {
  const { fakeSupabase } = await import("@/test/fake-supabase");
  return { createClient: async () => fakeSupabase({}) };
});
const property = { id: "p1", name: "Oakmere House" };
vi.mock("@/core/properties", () => ({
  getCurrentProperty: async () => ({ current: property, properties: [property] }),
  getPropertyScope: async () => ({
    mode: "one",
    current: property,
    properties: [property],
    locationIds: ["p1"],
  }),
}));
vi.mock("@/core/property-limits", async (orig) => ({
  ...(await orig<object>()),
  propertyLimits: async () => ({ failed: false, limited: new Map(), locations: [] }),
}));
vi.mock("@/modules/reporting/reports/access", () => ({
  reportAccess: (_d: unknown, _l: unknown, scope: unknown) => ({ state: "open", scope }),
}));
vi.mock("@/core/home", async (orig) => ({
  ...(await orig<object>()),
  loadMenuScope: async () => (h.ownOnly ? {} : null),
}));
vi.mock("@/core/mfa", () => ({ getMfaLevel: async () => ({ next: "aal1" }) }));
vi.mock("../_dashboard/data", async (orig) => ({
  ...(await orig<object>()),
  loadChecksToday: async () =>
    ok([
      { run_status: "completed", is_overdue: false },
      { run_status: null, is_overdue: true },
    ]),
  loadApprovals: async () => ok(4),
  loadShiftsToday: async () => none,
  loadForecasts: async () => ({ data: null, error: "failed" }),
  loadEventsToday: async () => ok([]),
  loadAllergenCounts: async () => ok({ approved: 20, total: 22 }),
  loadFoodSafetyWeek: async () => ok([]),
  loadLabour: async () => ok({ kind: "shown", pence: 123456, budgetPence: 150000 }),
}));
vi.mock("@/core/tenancy", async (orig) => {
  const { MODULE_KEYS } = await import("@/core/modules");
  const { PERMISSIONS } = await import("@/core/permissions");
  return {
    ...(await orig<object>()),
    getWorkspace: async () => ({
      user: { id: "u", email: "a@b.c", fullName: "Priya Shah", aal: h.aal },
      organisation: { id: "org", slug: "x", name: "Oakmere", created_at: "2026-01-01T00:00:00Z" },
      membershipId: "m",
      permissions: new Set(h.perms ?? PERMISSIONS),
      enabledModules: new Set(h.modules ?? MODULE_KEYS),
      departmentIds: new Set(),
      assignedLocationIds: new Set(["p1"]),
      unreadCount: 0,
    }),
  };
});

const page = async () => {
  const { default: Page } = await import("./page");
  return drawn(
    await Page({
      params: Promise.resolve({ orgSlug: "x" }),
      searchParams: Promise.resolve({ period: "week" }),
    } as never),
  );
};
const box = (html: string, id: string) =>
  html.match(new RegExp(`<section data-${id}[\\s\\S]*?</section>`))?.[0] ?? "";
const words = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

describe("Reports", () => {
  beforeEach(() => {
    h.perms = h.modules = null;
    h.ownOnly = false;
    h.aal = "aal1";
  });

  it("has one box per group with one row per report, each with Open and the three downloads", async () => {
    const html = await page();
    const { REPORTS, GROUPS } = await import("@/modules/reporting/reports/registry");
    for (const g of GROUPS) {
      const b = box(html, `reports="${g}"`);
      const open = REPORTS.filter((r) => r.group === g);
      expect(b.match(/data-row/g) ?? [], g).toHaveLength(
        // The Performance summary is a page, listed first.
        open.length + (g === GROUPS[0] ? 1 : 0),
      );
      for (const r of open.filter((x) => !x.pay)) {
        expect(b).toContain(`href="/app/x/reports/${r.key}?period=week&amp;location=p1"`);
        for (const f of ["xlsx", "csv", "pdf"])
          expect(b).toContain(
            `/reports/${r.key}/download?period=week&amp;location=p1&amp;format=${f}"`,
          );
      }
    }
  });

  it("the number beside each group is the number of reports under it", async () => {
    const html = await page();
    const { GROUPS } = await import("@/modules/reporting/reports/registry");
    for (const g of GROUPS) {
      const b = box(html, `reports="${g}"`);
      const [head] = b.split("</h3>").slice(1);
      expect(words(head).match(/^\d+/)?.[0], g).toBe(String(b.match(/data-row/g)?.length));
    }
  });

  it("gives each group its colour for the cards, with the Performance summary first", async () => {
    const html = await page();
    expect(
      [...html.matchAll(/data-reports="\w+" data-tone="(\w+)"/g)].slice(0, 3).map((m) => m[1]),
    ).toEqual(["peach", "mauve", "cream"]);
    const first = box(html, 'reports="operations"');
    expect(first.indexOf("/reports/performance")).toBeLessThan(
      first.indexOf("/reports/operations"),
    );
  });

  it("offers a pay report's sign-in step in place of Open and Download", async () => {
    const pay = box(await page(), 'reports="pay"');
    expect(pay).toContain("/account/security?next=");
    expect(pay).not.toContain("/reports/payroll?");
    expect(pay).not.toContain("format=");
    h.aal = "aal2";
    const on = box(await page(), 'reports="pay"');
    expect(on).toContain("/reports/payroll?");
    expect(on).not.toContain("/account/security");
  });

  it("shows 'Figures by area' with one box per menu the person has figures for", async () => {
    const html = await page();
    expect(html).toContain("Figures by area");
    expect([...html.matchAll(/data-figures="(\w+)"/g)].map((m) => m[1])).toEqual([
      "operations",
      "fnb",
      "people",
      "safety",
    ]);
    h.perms = ["checklists.view", "checklists.complete", "reports.view"];
    const few = [...(await page()).matchAll(/data-figures="(\w+)"/g)].map((m) => m[1]);
    expect(few).not.toContain("people");
  });

  it("the figures equal the area dashboard's, and a failed or empty one says so", async () => {
    h.aal = "aal2";
    const html = await page();
    const { FiguresCard } = await import("../areas/_areas/figures-card");
    const { getWorkspace } = await import("@/core/tenancy");
    const { getPropertyScope } = await import("@/core/properties");
    const { londonToday } = await import("@/core/time");
    const ws = await getWorkspace("x");
    const ctx = {
      ws,
      scope: await getPropertyScope(ws),
      today: londonToday(),
      month: "",
      query: {},
    };
    const area = words(
      renderToStaticMarkup(await FiguresCard({ ctx: ctx as never, area: "operations" })),
    );
    const ops = words(box(html, 'figures="operations"'));
    for (const v of ["1 of 2", "4"]) {
      expect(area).toContain(v);
      expect(ops).toContain(v);
    }
    expect(words(box(html, 'figures="people"'))).toContain("£1,234.56");
    const fnb = words(box(html, 'figures="fnb"'));
    expect(fnb).toMatch(/Covers.{0,20}Unavailable/);
    expect(fnb).toMatch(/Events today 0/);
    expect(fnb).toMatch(/Event guests.{0,40}No data/);
  });

  it("leaves the figures out when there are none, or for someone limited to departments", async () => {
    h.ownOnly = true;
    expect(await page()).not.toContain("data-figures=");
    h.ownOnly = false;
    h.perms = [];
    h.modules = [];
    expect(await page()).not.toContain("data-figures=");
  });

  it("every report finds its words, also with nothing recorded (Spa: therapist use)", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    await page();
    expect(
      said.mock.calls
        .map((c) => String(c[0]))
        .filter((x) => /INSUFFICIENT_PATH|MISSING_MESSAGE|FORMATTING_ERROR|IntlError/.test(x)),
    ).toEqual([]);
    said.mockRestore();
  });

  it("links to no area dashboard", async () => {
    expect(await page()).not.toMatch(/\/areas\//);
  });
});
