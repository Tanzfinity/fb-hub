import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { FORBIDDEN_DIGEST } from "@/core/permissions";
import { drawn } from "@/test/drawn";
import type { FakeResult } from "@/test/fake-supabase";

/**
 * "You may not see this" is an answer, not a fault: no page or file reads first and then fails, says that
 * something could not be loaded, or links to a page the person can't open.
 */
const M1 = "11111111-1111-4111-8111-111111111111";
const REFUSED: FakeResult = { data: null, error: { code: "42501" } };
const h = vi.hoisted(() => ({
  db: {} as Record<string, unknown>,
  perms: [] as string[],
  reads: [] as string[],
  aal: "aal2",
  former: [] as unknown[],
  team: [] as unknown[],
}));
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
  usePathname: () => "/app/x",
}));
vi.mock("@/lib/site-origin", () => ({}));
vi.mock("@/lib/supabase/server", async () => {
  const { fakeSupabase } = await import("@/test/fake-supabase");
  return {
    createClient: async () => {
      const db = fakeSupabase(h.db as Record<string, FakeResult>);
      const noted = (read: (name: string) => unknown) => (name: string) => {
        h.reads.push(name);
        return read(name);
      };
      return { ...db, from: noted(db.from), rpc: noted(db.rpc) };
    },
  };
});
vi.mock("@/core/auth", async (orig) => ({
  ...(await orig<object>()),
  getSessionClaims: async () => ({ aal: h.aal }),
}));
vi.mock("@/core/mfa", () => ({ getMfaLevel: async () => ({ current: "aal1", next: "aal2" }) }));
vi.mock("@/app/admin/guard", async () => {
  const { createClient } = await import("@/lib/supabase/server");
  return { requireAdmin: createClient };
});
vi.mock("@/core/tenancy", async (orig) => {
  const { MODULE_KEYS } = await import("@/core/modules");
  return {
    ...(await orig<object>()),
    getWorkspace: async () => ({
      user: { id: "u", email: "a@b.c", fullName: "Priya Shah", isAnonymous: false, aal: h.aal },
      organisation: { id: "org", slug: "x", name: "Oakmere" },
      membershipId: "m",
      role: { id: "r", name: "HR" },
      jobPositions: [],
      workspaceLevel: "management",
      permissions: new Set(h.perms),
      enabledModules: new Set(MODULE_KEYS),
      unreadCount: 0,
    }),
  };
});
vi.mock("@/core/properties", () => ({
  getCurrentProperty: async () => ({
    current: { id: "l1", name: "Oakmere House" },
    properties: [{ id: "l1", name: "Oakmere House" }],
  }),
}));
vi.mock("@/core/people", () => ({
  listPeople: async () => [],
  listPeopleEver: async () => [],
  listFormerPeople: async () => h.former,
  listTeam: async () => h.team,
  withCurrent: async () => [],
  displayName: () => "Rhys Lewis",
}));

const props = (params: object, searchParams: object = {}) =>
  ({
    params: Promise.resolve({ orgSlug: "x", ...params }),
    searchParams: Promise.resolve(searchParams),
  }) as never;

beforeEach(() => {
  Object.assign(h, { db: {}, perms: [], reads: [], aal: "aal2", former: [], team: [] });
});

describe("stock pages without stock.count or stock.manage", () => {
  it.each([
    ["stock", () => import("./stock/page")],
    ["deliveries", () => import("./stock/deliveries/page")],
    ["waste", () => import("./stock/waste/page")],
    ["stocktakes", () => import("./stock/stocktakes/page")],
  ])("%s gives the no-access page and reads nothing", async (_name, page) => {
    await expect((await page()).default(props({}))).rejects.toMatchObject({
      digest: FORBIDDEN_DIGEST,
    });
    expect(h.reads).toEqual([]);
  });

  it("opens for somebody who only counts", async () => {
    h.perms = ["stock.count"];
    const html = await drawn(await (await import("./stock/deliveries/page")).default(props({})));
    expect(html).not.toContain(messages.stock.loadError);
  });
});

it("the cash flow file is a 404, before anything is read, without the permission", async () => {
  h.db = { fin_setup: REFUSED };
  const { GET } = await import("./finance/cash-flow/download/route");
  const res = await GET({ nextUrl: new URL("https://x.test/?format=csv") } as never, props({}));
  expect(res.status).toBe(404);
  expect(h.reads).toEqual([]);
});

describe("a repair job made from an issue", () => {
  const job = {
    id: M1,
    title: "Fridge",
    status: "open",
    priority: "normal",
    location_id: "l1",
    source_type: "incident",
    source_id: "i1",
    reported_at: "2026-12-01T10:00:00Z",
  };
  const open = async () =>
    drawn(await (await import("./maintenance/[jobId]/page")).default(props({ jobId: M1 })));

  it("links to the issue for who can read it, and not for anybody else", async () => {
    h.db = { mt_jobs: { data: job }, incident_reports: { data: { id: "i1" } } };
    expect(await open()).toContain("/app/x/issues/i1");
    h.db = { mt_jobs: { data: job } };
    expect(await open()).not.toContain("/issues/");
  });
});

describe("the Regulatory Library console", () => {
  it("opens without two-step sign-in and never asks for what needs it", async () => {
    h.aal = "aal1";
    h.db = { reg_admin_ai_status: REFUSED };
    const html = await drawn(await (await import("@/app/admin/regulatory/page")).default());
    expect(h.reads).not.toContain("reg_admin_ai_status");
    expect(html).toContain(messages.platformAdmin.regulatory.analysis.twoStep);
  });
});

describe("the pay of somebody who left", () => {
  const open = async (search = {}) =>
    (await import("./staff/pay/left/[membershipId]/page")).default(
      props({ membershipId: M1 }, search),
    );
  const left = { userId: "u9", membershipId: M1, name: "Kwame Clarke" };

  it("opens with pay.manage, from the first day without a rate", async () => {
    h.perms = ["pay.manage"];
    h.former = [left];
    const html = await drawn(await open({ day: "2026-12-14" }));
    expect(html).toContain("Pay of Kwame Clarke");
    expect(html).toContain('value="2026-12-14"');
  });

  it("is not found without pay.manage, or for a person who isn't there", async () => {
    h.former = [left];
    await expect(open()).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
    Object.assign(h, { perms: ["pay.manage"], former: [] });
    await expect(open()).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
  });

  it("asks for two-step sign-in before it names anybody", async () => {
    Object.assign(h, { perms: ["pay.manage"], former: [left], aal: "aal1" });
    h.db = {};
    const html = await drawn(await open());
    expect(html).not.toContain("Kwame");
    expect(h.reads).not.toContain("pay_history");
  });

  it("sends somebody who works here again to their own page", async () => {
    Object.assign(h, { perms: ["pay.manage"], team: [{ membershipId: M1 }] });
    await expect(open()).rejects.toThrow("NEXT_REDIRECT");
  });
});
