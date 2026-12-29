import type { ReactNode } from "react";
import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { drawn } from "@/test/drawn";

/** The real My work page (design 2026-12-23, section 6) with every read answered by the test. */
const h = vi.hoisted(() => ({
  items: (async () => []) as () => Promise<unknown>,
  leave: [] as unknown[],
  updates: [] as unknown[] | null,
  waiting: [] as unknown[] | null,
  unread: 0,
  perms: null as string[] | null,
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
  usePathname: () => "/app/x/inbox",
}));
vi.mock("@/components/action-centre/action-list", async (orig) => ({
  ...(await orig<object>()),
  getActionItems: () => h.items(),
}));
// The real getPendingLeave runs, so the permission check in it is the one tested.
vi.mock("@/lib/supabase/server", async () => {
  const { fakeSupabase } = await import("@/test/fake-supabase");
  return {
    createClient: async () =>
      fakeSupabase({
        leave_requests: { data: h.leave },
        leave_types: { data: [{ id: "toil", name: "Time off in lieu" }] },
      }),
  };
});
vi.mock("@/components/app-shell/needs-from-page", () => ({ NeedsFromPage: () => null }));
vi.mock("./_lib/load", () => ({
  loadUpdates: async () => h.updates,
  loadWaiting: async () => h.waiting,
}));
vi.mock("@/modules/rota/requests/actions", () => ({
  decideRequest: async () => ({}),
  approveLeaveRequests: async () => ({}),
}));
vi.mock("@/core/tenancy", async (orig) => {
  const { MODULE_KEYS } = await import("@/core/modules");
  const { PERMISSIONS } = await import("@/core/permissions");
  return {
    ...(await orig<object>()),
    getWorkspace: async () => ({
      user: { id: "u", email: "a@b.c", fullName: "Priya Shah" },
      organisation: { id: "org", slug: "x", name: "Oakmere" },
      membershipId: "m",
      permissions: new Set(h.perms ?? PERMISSIONS),
      enabledModules: new Set(MODULE_KEYS),
      unreadCount: h.unread,
    }),
  };
});

const item = (kind: string, n: number, over: object = {}) => ({
  kind,
  ref_id: `${kind}-${n}`,
  title: `${kind} ${n}`,
  detail: "",
  link: `/open/${kind}-${n}`,
  severity: 2,
  due_at: null,
  snoozed_until: null,
  ...over,
});
const many = (kind: string, n: number) => Array.from({ length: n }, (_, i) => item(kind, i + 1));
const request = (n: number) => ({
  id: `leave_pending-${n}`,
  membership_id: `m${n}`,
  kind: "other",
  leave_type_id: "toil",
  starts_on: "2026-12-29",
  ends_on: "2026-12-29",
  note: "A private reason",
});

async function page(sp: Record<string, string> = {}): Promise<string> {
  const { default: Page } = await import("./page");
  const node = (await Page({
    params: Promise.resolve({ orgSlug: "x" }),
    searchParams: Promise.resolve(sp),
  } as Parameters<typeof Page>[0])) as ReactNode;
  return drawn(node);
}
const words = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const box = (html: string, g: string) =>
  html.match(new RegExp(`<section[^>]*data-work="${g}"[\\s\\S]*?</section>`))?.[0] ?? "";
const rows = (html: string) => html.match(/<li[^>]*data-row/g)?.length ?? 0;

beforeEach(() => {
  h.items = async () => [
    ...many("task_overdue", 5),
    ...many("leave_pending", 2),
    ...many("sop_review", 2),
    ...many("qualification_expired", 3),
  ];
  h.leave = [request(1), request(2)];
  h.updates = [];
  h.waiting = [];
  h.unread = 0;
  h.perms = null;
});

describe("My work", () => {
  it("All shows the three groups with three rows each and 'See N more'", async () => {
    const html = await page();
    expect(rows(box(html, "checks"))).toBe(3);
    expect(words(box(html, "checks"))).toContain("See 2 more");
    expect(rows(box(html, "approve"))).toBe(3);
    expect(rows(box(html, "team"))).toBe(3);
    // A phone shows two of the three, so only a phone has the link.
    expect(box(html, "team")).toMatch(/class="[^"]*md:hidden"[^>]*href="[^"]*tab=team"/);
  });

  it("a group's own tab shows only that group, all its rows", async () => {
    const html = await page({ tab: "checks" });
    expect(rows(box(html, "checks"))).toBe(5);
    expect(box(html, "checks")).not.toContain("See ");
    expect(box(html, "approve")).toBe("");
  });

  it("the tab numbers and the line under the title agree, and the old address opens All", async () => {
    for (const tab of ["", "needs", "nonsense"]) {
      const text = words(await page({ tab }));
      expect(text).toMatch(/12 things\s+waiting for you\s*, most urgent first/);
      for (const name of [
        "All 12",
        "Checks 5",
        "To approve 4",
        "Team 3",
        "Waiting on others",
        "Updates",
      ])
        expect(text).toContain(name);
    }
  });

  it("leave has Approve that sends what the Approvals page sends, and Decline that asks first", async () => {
    const html = box(await page(), "approve");
    const form = html.match(/<form[\s\S]*?<\/form>/)![0];
    expect(form).toContain('name="kind" value="leave"');
    expect(form).toContain('name="requestId" value="leave_pending-1"');
    expect(form).toContain('name="orgSlug" value="x"');
    expect(form).toMatch(/type="button"[^>]*aria-expanded="false"[^>]*><span>Decline/);
    expect(form).not.toContain('value="decline"');
    expect(form).toMatch(/name="decision"[^>]*value="approve"|value="approve"[^>]*name="decision"/);
    expect(words(html)).toContain("time off in lieu");
  });

  it("the person's own note is only in the full form, never in the row", async () => {
    expect(await page()).not.toContain("A private reason");
    const html = box(await page({ tab: "approve" }), "approve");
    expect(html.match(/Add a note or ask a question/g)).toHaveLength(2);
    const form = html.match(/<details[\s\S]*?<\/details>/)![0];
    expect(form).toContain("A private reason");
    expect(form).toContain('value="clarify"');
    expect(html.replace(/<details[\s\S]*?<\/details>/g, "")).not.toContain("A private reason");
  });

  it("someone without the rota permission gets Open, never Decline or Approve", async () => {
    h.perms = [];
    const html = await page();
    expect(html).not.toContain('name="decision"');
    expect(html).not.toContain("Select several");
  });

  it("a leave item whose request is no longer waiting gets Open", async () => {
    h.leave = [request(1)];
    const html = box(await page(), "approve");
    expect(html.match(/<form/g)).toHaveLength(1);
    expect(html).toContain("/open/leave_pending-2");
  });

  it("Select several needs two or more requests and opens the bulk list", async () => {
    expect(await page()).toContain("tab=approve&amp;several=1");
    const several = await page({ tab: "approve", several: "1" });
    expect(several.match(/type="checkbox"/g)!.length).toBe(3);
    expect(several).toContain("Leave: leave_pending 1");
    h.leave = [request(1)];
    expect(await page()).not.toContain("several=1");
    expect(await page({ tab: "approve", several: "1" })).not.toContain('type="checkbox"');
  });

  it("a list that could not be read says so and shows no number", async () => {
    h.items = async () => null;
    const html = await page();
    expect(words(html)).toContain("could not be loaded");
    expect(html).not.toContain("0 things");
    expect(words(html)).not.toMatch(/All \d|Checks \d/);
    h.updates = null;
    expect(words(await page({ tab: "updates" }))).toContain("could not be loaded");
  });

  it("Updates shows the unread number and opens each notification without fetching it early", async () => {
    h.unread = 4;
    h.updates = [
      {
        id: "n1",
        title: "Rota published",
        link: "/",
        read_at: null,
        created_at: "2026-12-23T10:00:00Z",
      },
    ];
    const html = await page({ tab: "updates" });
    expect(words(html)).toContain("Updates 4");
    expect(html).toContain("/app/x/notifications/n1");
    expect(words(html)).toContain("Unread");
  });

  it("with nothing to do it says so, and the other lists are one tap away", async () => {
    h.items = async () => [];
    const html = await page();
    expect(words(html)).toContain("Nothing waiting for you");
    expect(html).toContain('href="/app/x/actions"');
    expect(html).toContain('href="/app/x/approvals"');
  });
});
