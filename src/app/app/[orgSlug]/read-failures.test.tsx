import type { ReactNode } from "react";
import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { FAILED, fakeSupabase, type FakeResult } from "@/test/fake-supabase";

/**
 * A page whose main read failed must not say "Page not found", "nothing here" or show default
 * settings: it stops, and the error page offers "Try again" (code audit M5). Whether the row is
 * missing or could not be read are two different answers.
 */
const state = vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project.example.test";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "publishable-key-for-tests";
  return { client: {} as unknown };
});
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<object>()),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: () => {
    throw new Error("REDIRECT");
  },
}));
vi.mock("next/headers", () => ({ cookies: async () => new Map(), headers: async () => new Map() }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => state.client }));
vi.mock("@/core/tenancy", async (original) => ({
  ...(await original<object>()),
  can: () => true,
  requireModule: () => {},
  requirePermission: () => {},
  getWorkspace: async () => ({
    organisation: { id: "o1", slug: "test", name: "Test" },
    user: { id: "u1", aal: "aal1" },
    membershipId: "m-me",
    permissions: new Set(),
    assignedLocationIds: new Set(["l1"]),
    departmentIds: new Set(),
    wholePropertyLocationIds: new Set(["l1"]),
    grantedModules: new Set(),
    managedDepartmentIds: new Set(),
    role: { name: "Manager" },
    orgModules: new Set(),
    allDepartments: true,
    locations: [{ id: "l1", name: "Hotel" }],
    enabledModules: new Set(["hr_pay"]),
  }),
}));
vi.mock("@/components/app-shell/workspace-menus", () => ({ loadMenus: async () => ({}) }));
vi.mock("@/core/people", () => ({
  listTeam: async () => [],
  listPeople: async () => [],
  listPeopleEver: async () => [],
  listFormerPeople: async () => [],
  withCurrent: async () => [],
  displayName: () => "",
}));

type Results = Record<string, FakeResult>;
type AnyPage = (props: never) => Promise<ReactNode>;
const ID = "11111111-1111-4111-8111-111111111111";
const names =
  "action briefing doc event handover invoice issue job asset item run shift stocktake supplier task template type room"
    .split(" ")
    .map((n) => [`${n}Id`, ID]);

function open(page: AnyPage, results: Results) {
  state.client = fakeSupabase(results);
  return page({
    params: Promise.resolve({
      orgSlug: "test",
      token: "a".repeat(32),
      ...Object.fromEntries(names),
    }),
    searchParams: Promise.resolve({}),
  } as never);
}

const detail: [string, () => Promise<{ default: unknown }>, string][] = [
  ["an audit", () => import("./audits/runs/[runId]/page"), "au_runs"],
  ["an audit action", () => import("./audits/actions/[actionId]/page"), "au_actions"],
  ["an audit template", () => import("./audits/templates/[templateId]/page"), "au_templates"],
  ["a briefing", () => import("./briefings/[briefingId]/page"), "briefings"],
  ["a checklist", () => import("./checklists/runs/[runId]/page"), "checklist_runs"],
  [
    "a checklist template",
    () => import("./checklists/templates/[templateId]/page"),
    "checklist_templates",
  ],
  ["a handover", () => import("./handovers/[handoverId]/page"), "handovers"],
  ["an issue", () => import("./issues/[issueId]/page"), "incident_reports"],
  ["a job", () => import("./maintenance/[jobId]/page"), "mt_jobs"],
  ["equipment", () => import("./maintenance/equipment/[assetId]/page"), "mt_assets"],
  ["a shift", () => import("./rota/shifts/[shiftId]/page"), "shifts"],
  ["a procedure", () => import("./sops/[docId]/page"), "sop_documents"],
  ["a stock item", () => import("./stock/items/[itemId]/page"), "st_items"],
  ["a stocktake", () => import("./stock/stocktakes/[stocktakeId]/page"), "st_stocktakes"],
  ["a supplier", () => import("./stock/suppliers/[supplierId]/page"), "suppliers"],
  ["a task", () => import("./tasks/[taskId]/page"), "tasks"],
  ["a lost item", () => import("./housekeeping/lost/[itemId]/page"), "hk_lost_items"],
];

describe("one record", () => {
  it.each(detail)("%s that could not be read is not 'Page not found'", async (_, load, table) => {
    const page = (await load()).default as AnyPage;
    await expect(open(page, {})).rejects.toThrow("NOT_FOUND");
    await expect(open(page, { [table]: FAILED })).rejects.toThrow("could not be loaded (57014)");
    // A word where the id belongs is an address that does not exist.
    await expect(open(page, { [table]: { error: { code: "22P02" } } })).rejects.toThrow(
      "NOT_FOUND",
    );
  });
});

const lists: [string, () => Promise<{ default: unknown }>, string][] = [
  ["Notifications", () => import("./notifications/page"), "notifications"],
  ["Checklist history", () => import("./checklists/history/page"), "checklist_runs"],
  ["Clocking settings", () => import("./rota/clocking/page"), "clock_settings"],
  ["The poster", () => import("./rota/clocking/poster/page"), "clock_settings"],
  [
    "Modules by department",
    () => import("./settings/modules/departments/page"),
    "department_modules",
  ],
  ["The person's own settings", () => import("./me/page"), "member_notification_settings"],
  ["The tablet at a property", () => import("@/app/kiosk/[token]/page"), "kiosk_info"],
];

describe("a list or settings", () => {
  it.each(lists)("%s stops when it could not be read", async (_, load, table) => {
    const page = (await load()).default as AnyPage;
    await expect(open(page, { [table]: FAILED })).rejects.toThrow("could not be loaded (57014)");
  });

  it("dates without leave are never reported as none", async () => {
    const { loadBlackouts } = await import("@/modules/rota/calendar");
    const from = (r: Results) =>
      loadBlackouts(fakeSupabase(r) as never, "o1", "l1", "2027-01-01", "2027-01-31");
    expect(await from({})).toEqual([]);
    await expect(from({ rota_events: FAILED })).rejects.toThrow("57014");
  });
});

describe("the minimum wage check of a new pay rate", () => {
  beforeEach(() => vi.resetModules());
  it("says so when it could not be done", async () => {
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));
    const { setPayRate } = await import("@/modules/hr/actions");
    const fd = new FormData();
    for (const [k, v] of Object.entries({
      orgSlug: "test",
      membershipId: ID,
      payType: "hourly",
      amount: "8.00",
      effectiveFrom: "2027-01-01",
    }))
      fd.set(k, v);
    state.client = fakeSupabase({ pay_rate_minimum: { data: null } });
    expect((await setPayRate({} as never, fd)).warning).toBeUndefined();
    state.client = fakeSupabase({ pay_rate_minimum: FAILED });
    expect(await setPayRate({} as never, fd)).toMatchObject({
      status: "success",
      warning: messages.hr.payWarnings.not_checked,
    });
  });
});
