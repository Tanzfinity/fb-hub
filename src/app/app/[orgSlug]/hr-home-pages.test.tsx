import type { ReactNode } from "react";
import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { drawn } from "@/test/drawn";
import type { FakeResult } from "@/test/fake-supabase";

/**
 * Personal pages and approvals after the Sunrise tidy-up: every control that moved behind a
 * button, a tab or a row is still there once and sends the same fields to the same action.
 */
const P1 = "11111111-1111-4111-8111-111111111111";
const h = vi.hoisted(() => ({
  db: {} as Record<string, unknown>,
  items: [] as unknown[] | null,
  approvals: {} as Record<string, unknown[]>,
  perms: null as string[] | null,
  level: "manager" as string,
  aal: "aal1" as string,
  reads: [] as string[],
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
      const rpc = (name: string) => {
        h.reads.push(name);
        return db.rpc(name);
      };
      return { ...db, rpc };
    },
  };
});
vi.mock("@/core/tenancy", async (orig) => {
  const { MODULE_KEYS } = await import("@/core/modules");
  const { PERMISSIONS } = await import("@/core/permissions");
  return {
    ...(await orig<object>()),
    getWorkspace: async () => ({
      user: { id: "u", email: "a@b.c", fullName: "Priya Shah", isAnonymous: false, aal: h.aal },
      organisation: { id: "org", slug: "x", name: "Oakmere" },
      membershipId: "m",
      role: { id: "r", name: "Owner" },
      jobPositions: [],
      workspaceLevel: h.level,
      permissions: new Set(h.perms ?? PERMISSIONS),
      enabledModules: new Set(MODULE_KEYS),
      unreadCount: 0,
    }),
  };
});
vi.mock("@/core/properties", () => ({
  getCurrentProperty: async () => ({
    current: { id: "l1", name: "Oakmere House" },
    properties: [
      { id: "l1", name: "Oakmere House" },
      { id: "l2", name: "Oakmere Brasserie" },
    ],
  }),
}));
vi.mock("@/core/staff-emails", () => ({ staffEmails: async () => new Map() }));
vi.mock("@/core/mfa", () => ({ getMfaLevel: async () => ({ current: "aal1", next: "aal2" }) }));
vi.mock("@/components/app-shell/section-tabs", () => ({ WorkforceTabs: () => null }));
vi.mock("@/core/people", () => ({
  listPeople: async () => [],
  listPeopleEver: async () => [],
  listFormerPeople: async () => [],
  displayName: () => "Rhys Lewis",
  listTeam: async () => [
    {
      membershipId: P1,
      name: "Anna Nowak",
      roleName: "Chef",
      inReach: true,
      inHrReach: true,
      locationIds: ["l1"],
    },
  ],
}));
vi.mock("@/components/app-shell/needs-from-page", () => ({ NeedsFromPage: () => null }));
vi.mock("@/components/app-shell/nav-items", () => ({
  buildNavItems: async () => [{ href: "/app/x/tasks", label: "Tasks list", icon: "tasks" }],
}));
vi.mock("@/components/app-shell/workspace-menus", () => ({
  loadMenus: async () => ({ base: "/app/x", scope: null, menus: [], settings: [], pages: [] }),
}));
vi.mock("@/components/app-shell/preferences-card", () => ({ PreferencesCard: () => null }));
vi.mock("@/components/action-centre/action-list", async (orig) => ({
  ...(await orig<object>()),
  getActionItems: async () => h.items,
}));
vi.mock("@/components/approvals/approvals", async (orig) => ({
  ...(await orig<object>()),
  getApprovals: async () => ({
    bills: [],
    sops: [],
    handovers: [],
    issues: [],
    leave: [],
    claims: [],
    swaps: [],
    availability: [],
    ...h.approvals,
  }),
}));

async function page(
  load: Promise<{ default: unknown }>,
  sp: Record<string, string> = {},
  params: Record<string, string> = {},
) {
  const Page = (await load).default as (p: object) => Promise<ReactNode>;
  return drawn(
    await Page({
      params: Promise.resolve({ orgSlug: "x", ...params }),
      searchParams: Promise.resolve(sp),
    }),
  );
}
const words = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&#x27;", "'")
    .replaceAll("&amp;", "&")
    .replace(/\s+/g, " ");
const outside = (html: string) => html.replace(/<details[\s\S]*?<\/details>/g, "");
/** Field names in the first form that holds `having`. */
const names = (html: string, having: string) => {
  const form = (html.match(/<form[\s\S]*?<\/form>/g) ?? []).find((f) => f.includes(having)) ?? "";
  return [...new Set([...form.matchAll(/ name="([^"]+)"/g)].map((m) => m[1]))].sort();
};

beforeEach(() => {
  h.db = {};
  h.items = [];
  h.approvals = {};
  h.perms = null;
  h.level = "manager";
  h.aal = "aal1";
  h.reads = [];
});

describe("Me", () => {
  const me = () => page(import("./me/page"));

  it("the list of every page is on phones only: a computer has All pages in the header", async () => {
    for (const level of ["manager", "staff"]) {
      h.level = level;
      const nav = (await me()).match(/<nav[^>]*aria-labelledby="me-everything"[^>]*>/)?.[0] ?? "";
      expect(nav).toMatch(/class="[^"]*\bmd:hidden\b/);
    }
    expect(await me()).toContain("Tasks list");
  });

  it("staff keep their own links, and the HR link says two-step sign-in", async () => {
    h.level = "staff";
    const html = await me();
    expect(words(html)).toContain("My requests and time off");
    expect(words(html)).toContain("Pay, contract and other HR details (two-step sign-in)");
    expect(html).toContain("/account/security?next=");
  });

  it("shows Ask HR, Well-being and a waiting survey only when there is something behind them", async () => {
    expect(await me()).not.toMatch(/me\/(ask-hr|well-being|survey)/);
    h.db.hr_listening_mine = {
      data: {
        ask_hr: true,
        well_being: true,
        surveys: [{ id: "s1", title: "How is work?", ends_on: "2027-01-08" }],
      },
    };
    const html = await me();
    for (const href of ["me/ask-hr", "me/well-being", "me/survey/s1"]) expect(html).toContain(href);
    expect(words(html)).toContain("A short survey, until 08/01/2027");
  });

  it("birthday, reminders and notification settings send the same fields", async () => {
    const html = await me();
    expect(names(html, 'name="day"')).toEqual(["day", "month", "orgSlug"]);
    expect(names(html, 'name="reminders"')).toEqual(["orgSlug", "reminders"]);
    expect(names(html, 'name="quiet_from"')).toEqual([
      "orgSlug",
      ...[
        "events",
        "general",
        "maintenance",
        "operations",
        "people",
        "rota",
        "safety",
        "stock",
      ].map((a) => `push_${a}`),
      "quiet_from",
      "quiet_to",
    ]);
    expect(words(html)).toContain("Urgent safety alerts");
  });
});

describe("Action Centre", () => {
  const actions = (sp?: Record<string, string>) => page(import("./actions/page"), sp);
  const item = (n: number, over: object = {}) => ({
    kind: "task_overdue",
    ref_id: `t${n}`,
    title: `Task ${n}`,
    detail: "",
    link: `/tasks/t${n}`,
    severity: n === 1 ? 1 : 2,
    due_at: null,
    snoozed_until: null,
    location_id: n === 3 ? "l2" : "l1",
    owner_id: n === 2 ? "u" : null,
    owner_name: null,
    ...over,
  });

  it("shows this property's items with how many are urgent, and filters by address", async () => {
    h.items = [item(1), item(2), item(3)];
    const html = await actions();
    expect(words(html)).toContain("Needs attention 2, 1 urgent");
    expect(html).not.toContain("Task 3");
    expect(await actions({ scope: "all" })).toContain("Task 3");
    const mine = await actions({ owner: "me" });
    expect(mine).toContain("Task 2");
    expect(mine).not.toContain("Task 1");
  });

  it("only managers have More on a row", async () => {
    h.items = [item(1)];
    expect(await actions()).toContain('aria-controls="manage-task_overdue-t1"');
    h.perms = [];
    const html = await actions();
    expect(html).toContain("/tasks/t1");
    expect(html).not.toContain("aria-controls");
    expect(html).not.toContain("settings=1");
  });

  it("the settings open from the button and send the same fields", async () => {
    expect(await actions()).toContain("settings=1#escalation");
    expect(names(await actions({ settings: "1" }), 'name="raise"')).toEqual([
      "alert",
      "alertsOn",
      "orgSlug",
      "raise",
    ]);
    h.perms = [];
    expect(await actions({ settings: "1" })).not.toContain('name="raise"');
  });

  it("a corrective action keeps its line on what it is for and its form in the row", async () => {
    h.db = {
      corrective_actions: {
        data: [{ id: "c1", title: "Fridge at 9.1°C", details: null, location_id: "l1" }],
      },
    };
    const html = await actions({ tab: "corrective" });
    expect(words(html)).toContain("Raised automatically when a reading is outside its safe range");
    expect(names(html, 'name="actionId"')).toEqual(["actionId", "orgSlug", "resolution"]);
    h.perms = [];
    expect(await actions({ tab: "corrective" })).not.toContain('name="resolution"');
  });

  it("a list that could not be read says so, never 'nothing needs attention'", async () => {
    h.items = null;
    const html = words(await actions());
    expect(html).toContain("couldn't be loaded");
    expect(html).not.toContain("Nothing needs your attention");
    expect(html).not.toMatch(/Needs attention \d/);
  });
});

describe("Approvals", () => {
  const approvals = (sp?: Record<string, string>) => page(import("./approvals/page"), sp);
  const leave = (n: number) => ({
    id: `l${n}`,
    membershipId: "p1",
    kind: "other",
    typeName: "Holiday",
    startsOn: "2026-12-29",
    endsOn: "2026-12-30",
    note: "A private reason",
  });

  it("leave: Decline and Approve are on the row, the note is behind its own words", async () => {
    h.approvals = { leave: [leave(1)] };
    const html = await approvals();
    const row = outside(html);
    expect(names(row, 'value="l1"')).toEqual(["decision", "kind", "orgSlug", "requestId"]);
    // Decline asks "are you sure" first, so the row itself cannot decline.
    expect(row).toMatch(/type="button"[^>]*aria-expanded="false"[^>]*><span>Decline/);
    expect(row).not.toContain('value="decline"');
    expect(row).toMatch(/value="approve"/);
    expect(row).not.toContain('name="note"');
    expect(row).not.toContain("A private reason");
    expect(names(html.match(/<details[\s\S]*<\/details>/)![0], 'name="note"')).toEqual([
      "decision",
      "kind",
      "note",
      "orgSlug",
      "requestId",
    ]);
    expect(html).toContain("/approvals/requests");
  });

  it("every other kind sends what it sent before", async () => {
    h.approvals = {
      sops: [{ versionId: "v1", documentId: "d1", title: "Hand washing", versionNo: 2 }],
      handovers: [
        { id: "h1", shiftLabel: "Evening", locationId: "l1", submittedAt: "2026-12-23T10:00:00Z" },
        { id: "h2", shiftLabel: "Morning", locationId: "l1", submittedAt: "2026-12-23T10:00:00Z" },
      ],
      issues: [{ id: "i1", title: "Lift out of order", severity: "high", locationId: "l1" }],
      claims: [
        {
          id: "c1",
          membershipId: "p1",
          startsAt: "2026-12-29T09:00:00Z",
          endsAt: "2026-12-29T17:00:00Z",
        },
      ],
      swaps: [
        {
          id: "s1",
          fromMembershipId: "p1",
          takerMembershipId: "p1",
          startsAt: "2026-12-29T09:00:00Z",
          endsAt: "2026-12-29T17:00:00Z",
        },
      ],
      availability: [
        {
          id: "a1",
          membershipId: "p1",
          weekday: 2,
          startTime: null,
          endTime: null,
          startsOn: null,
          endsOn: null,
          note: "College",
        },
      ],
    };
    const html = await approvals();
    expect(html).toMatch(/name="action" value="approve"/);
    expect(names(html, 'value="reject"')).toEqual(["action", "comment", "orgSlug", "versionId"]);
    expect(html).toContain("/app/x/sops/d1");
    expect(html.match(/name="handoverId" value="h1"/g)).toHaveLength(2);
    expect(names(html, 'name="issueId"')).toEqual(["issueId", "orgSlug"]);
    expect(names(html, 'name="claimId"')).toEqual(["claimId", "decision", "orgSlug"]);
    expect(names(html, 'name="swapId"')).toEqual(["decision", "orgSlug", "swapId"]);
    expect(names(html, 'name="availabilityId"')).toEqual([
      "availabilityId",
      "decision",
      "note",
      "orgSlug",
    ]);
    expect(words(html)).toContain("College");
  });

  it("nothing is ticked or marked as read that is not on the screen", async () => {
    h.approvals = {
      availability: Array.from({ length: 30 }, (_, i) => ({
        id: `a${i}`,
        membershipId: "p1",
        weekday: 1,
      })),
      handovers: Array.from({ length: 5 }, (_, i) => ({ id: `h${i}`, shiftLabel: "Evening" })),
    };
    const all = await approvals();
    expect(all.match(/name="availabilityId"/g)).toHaveLength(3);
    expect(all).not.toContain("Mark all as read");
    const one = await approvals({ kind: "availability" });
    expect(one.match(/name="availabilityId"/g)).toHaveLength(30);
    expect(one).not.toContain("Show more");
    expect(await approvals({ kind: "handovers" })).toContain("Mark all as read");
  });

  it("several leave requests can still be approved together", async () => {
    h.approvals = { leave: [leave(1), leave(2)] };
    expect(await approvals()).toContain("several=1");
    const html = await approvals({ kind: "leave", several: "1" });
    expect(html.match(/type="checkbox"/g)).toHaveLength(3);
    h.approvals = { leave: [leave(1)] };
    expect(await approvals()).not.toContain("several=1");
  });
});

describe("Timesheets", () => {
  const sheets = (sp?: Record<string, string>) => page(import("./rota/timesheets/page"), sp);
  const entry = {
    id: "n1",
    membership_id: P1,
    shift_id: "s1",
    clock_in_at: "2026-12-21T09:00:00Z",
    clock_out_at: "2026-12-21T17:00:00Z",
    break_minutes_override: 25,
    status: "completed",
    method: "qr",
  };
  const week = (over: object = {}) => ({ time_entries: { data: [{ ...entry, ...over }] } });
  /** The entry's row as first seen, and what "Correct" opens. */
  const row = (html: string) => {
    const li = html.match(/<li[^>]*data-entry="n1"[\s\S]*?<\/li>/)?.[0] ?? "";
    const at = li.indexOf('id="correct-n1"');
    return at < 0 ? { seen: li, behind: "" } : { seen: li.slice(0, at), behind: li.slice(at) };
  };

  it("break buttons and 'No break taken' are behind Correct; the break length stays in the row", async () => {
    h.db = week();
    const { seen, behind } = row(await sheets());
    expect(words(seen)).toContain("Break 25 min");
    expect(words(seen)).toContain("Approve");
    expect(words(seen)).toMatch(/Correct/);
    expect(seen).not.toContain("No break taken");
    expect(seen).not.toContain("5 minutes less break");
    expect(behind).toMatch(/^id="correct-n1"[^>]* hidden/);
    for (const label of ["No break taken", "5 minutes less break", "5 minutes more break"])
      expect(behind).toContain(label);
    expect(names(behind, 'name="minutes"')).toEqual(["entryId", "minutes", "orgSlug", "seen"]);
    expect(names(behind, 'name="clockIn"')).toEqual([
      "breakMinutes",
      "clockIn",
      "clockOut",
      "entryId",
      "note",
      "orgSlug",
      "seen",
    ]);
  });

  it("shows every entry beside Approve all, so nobody approves times they have not seen", async () => {
    const at = (i: number) => ({ ...entry, id: `n${i}`, shift_id: null });
    h.db = { time_entries: { data: Array.from({ length: 40 }, (_, i) => at(i)) } };
    const html = await sheets();
    for (let i = 0; i < 40; i++) expect(html).toContain(`data-entry="n${i}"`);
    expect(words(html)).not.toContain("Show more");
  });

  it("a missing break on a long shift is still said in the row, sooner for an under-18", async () => {
    h.db = week({ break_minutes_override: 0 });
    expect(words(row(await sheets()).seen)).toContain("No break on a shift over 6 hours");
    const five = { break_minutes_override: 0, clock_out_at: "2026-12-21T14:00:00Z" };
    h.db = week(five);
    expect(words(row(await sheets()).seen)).not.toContain("No break on a shift");
    h.db = {
      ...week(five),
      rota_young_workers: {
        data: [{ membership_id: P1, from_date: "2026-12-01", to_date: "2027-01-01" }],
      },
    };
    expect(words(row(await sheets()).seen)).toContain("Under-18 with no break over");
  });

  it("nobody corrects or approves their own time, and an approved entry cannot be changed", async () => {
    h.db = week({ membership_id: "m" });
    let html = await sheets();
    expect(words(html)).toContain("Someone else approves your own time.");
    expect(html).not.toContain('id="correct-n1"');
    expect(html).not.toContain('name="entryId"');
    h.db = week({ status: "approved" });
    html = await sheets();
    expect(html).not.toContain('name="entryId"');
  });

  it("missing time is added from the button, with the same fields", async () => {
    expect(await sheets()).toContain("new=time#add-time");
    expect(names(await sheets({ new: "time" }), 'id="add-in"')).toEqual([
      "breakMinutes",
      "clockIn",
      "clockOut",
      "locationId",
      "membershipId",
      "note",
      "orgSlug",
    ]);
  });
});

/** Every field name on the page, so a control that moved to another tab is still found once. */
const fields = (html: string) => new Set([...html.matchAll(/ name="([^"]+)"/g)].map((m) => m[1]));

describe("Rota settings pages", () => {
  const planning = (sp?: Record<string, string>) => page(import("./rota/planning/page"), sp);
  const leave = (sp?: Record<string, string>) => page(import("./rota/leave/page"), sp);
  const people = (sp?: Record<string, string>) => page(import("./rota/people/page"), sp);

  it("Staffing levels: the add form opens from its button and sends the same fields", async () => {
    h.db = { rota_settings: { data: null } };
    const list = await planning();
    expect(list).toContain("tab=levels&amp;new=1");
    expect(list).not.toContain('name="headcount"');
    expect(list).toContain('name="coversPerHour"');
    expect(names(await planning({ new: "1" }), 'name="headcount"')).toEqual([
      "departmentId",
      "end",
      "headcount",
      "locationId",
      "orgSlug",
      "roleLabel",
      "start",
      "weekdays",
    ]);
  });

  it("every other planning form is on its own tab", async () => {
    const settings = await planning({ tab: "settings" });
    for (const f of [
      "swapsNeedApproval",
      "availabilityNeedsApproval",
      "leaveYearStartMonth",
      "defaultLeaveDays",
      "holidayPayPeriod",
      "rolledUpHolidayPay",
      "reminderHours",
      "lateAlertMinutes",
    ])
      expect(fields(settings)).toContain(f);
    const opening = await planning({ tab: "opening" });
    for (const f of ["opens_1", "closes_7", "closed_7", "startsAt", "endsAt"])
      expect(fields(opening)).toContain(f);
    expect(names(await planning({ tab: "events", new: "1" }), 'name="kind"')).toEqual([
      "endsOn",
      "kind",
      "locationId",
      "name",
      "note",
      "orgSlug",
      "startsOn",
    ]);
    expect(fields(await planning({ tab: "tags" }))).toContain("colour");
    expect(fields(await planning({ tab: "checks" }))).toContain("rule_rest_between");
  });

  it("someone who cannot see every property still cannot change the business settings", async () => {
    h.perms = ["rota.view", "rota.manage"];
    const html = await planning({ tab: "settings" });
    expect(html).toMatch(/<fieldset[^>]* disabled/);
    expect(words(html)).not.toContain("Save settings");
    expect(words(await planning({ tab: "checks" }))).not.toContain("Save checks");
    const types = await leave({ tab: "types", new: "1" });
    expect(fields(types)).not.toContain("payType");
  });

  it("Leave: recording, types and bank holidays are tabs with the same fields", async () => {
    h.db = { leave_types: { data: [{ id: "lt1", name: "Annual leave", pay_type: "paid" }] } };
    expect(names(await leave(), 'name="confirmCover"')).toEqual([
      "confirmCover",
      "endsOn",
      "hours",
      "membershipId",
      "note",
      "orgSlug",
      "startsOn",
      "typeId",
    ]);
    const types = await leave({ tab: "types" });
    expect(words(types)).toContain("never the reason");
    const save = names(types, 'name="payType"');
    expect(save).toContain("typeId");
    expect(names(await leave({ tab: "types", new: "1" }), 'id="new-type-pay"')).toEqual(
      save.filter((f) => f !== "typeId"),
    );
    const bank = await leave({ tab: "bank" });
    for (const f of ["region", "leaveDayHours", "year", "date"]) expect(fields(bank)).toContain(f);
    expect(words(bank)).toContain("check GOV.UK");
  });

  it("Working Time: one row a person, and the row's Edit opens the same forms", async () => {
    const list = await people();
    expect(words(list)).toContain("Only tick the opt-out if the person has signed");
    expect(list).toContain(`person=${P1}#p-${P1}`);
    expect(fields(list)).not.toContain("optOut");
    const open = await people({ person: P1 });
    expect(names(open, 'name="optOut"')).toEqual([
      "contractedHours",
      "holidayBasis",
      "leaveHours",
      "membershipId",
      "optOut",
      "orgSlug",
      "signedOn",
      "workingDays",
    ]);
    expect(names(open, 'name="everyWeeks"')).toEqual([
      "breakMinutes",
      "departmentId",
      "end",
      "endsOn",
      "everyWeeks",
      "firstWeek",
      "locationId",
      "membershipId",
      "orgSlug",
      "roleLabel",
      "start",
      "weekday",
    ]);
  });

  it("Shift notice: the law note is on every view and the window form keeps its field", async () => {
    const notice = (sp?: Record<string, string>) => page(import("./rota/notice/page"), sp);
    const views: Record<string, string>[] = [{}, { show: "all" }, { view: "hours" }];
    for (const sp of views) expect(words(await notice(sp))).toContain("Employment Rights Act 2025");
    expect(names(await notice(), 'name="windowHours"')).toEqual(["orgSlug", "windowHours"]);
  });
});

describe("A person's page", () => {
  const person = (sp?: Record<string, string>) =>
    page(import("./staff/[membershipId]/page"), sp, { membershipId: P1 });

  it("HR and pay ask for two-step sign-in once, and nothing is read before it", async () => {
    const html = await person({ tab: "pay" });
    expect(html.match(/\/verify\?next=/g)).toHaveLength(1);
    expect(html).toContain(encodeURIComponent("tab=pay"));
    expect(fields(html)).not.toContain("legal_name");
    expect(fields(html)).not.toContain("amount");
    for (const read of ["hr_get_personal", "pay_history", "hr_documents_list"])
      expect(h.reads).not.toContain(read);
  });

  it("after two-step sign-in the pay tab has the same forms; other tabs do not read HR data", async () => {
    h.aal = "aal2";
    h.db = {
      hr_get_personal: { data: { legal_name: "Anna" } },
      hr_starter: { data: { starter: false, list: [] } },
    };
    const html = await person({ tab: "pay" });
    expect(names(html, 'name="legal_name"')).toEqual([
      "address_line1",
      "address_line2",
      "date_of_birth",
      "emergency_name",
      "emergency_phone",
      "emergency_relationship",
      "legal_name",
      "membershipId",
      "ni",
      "orgSlug",
      "payroll_id",
      "postcode",
      "town",
    ]);
    expect(names(html, 'name="payType"')).toEqual([
      "amount",
      "effectiveFrom",
      "membershipId",
      "note",
      "orgSlug",
      "payType",
    ]);
    h.reads = [];
    await person();
    expect(h.reads).not.toContain("hr_get_personal");
    expect(h.reads).not.toContain("pay_history");
  });

  it("the pay tab is only for the person, HR and pay managers", async () => {
    h.perms = ["staff.view", "staff.manage"];
    expect(await person()).not.toContain("tab=pay");
    expect(words(await person({ tab: "pay" }))).toContain("Work details");
    expect(h.reads).not.toContain("hr_get_personal");
  });

  it("details, onboarding and qualifications keep their forms", async () => {
    h.db = {
      onboarding_steps: { data: [{ id: "s1", title: "Site tour" }] },
      skills: { data: [{ id: "k1", name: "Grill" }] },
    };
    expect(names(await person(), 'name="jobTitle"')).toEqual([
      "apprenticeshipStart",
      "employmentType",
      "jobTitle",
      "membershipId",
      "notes",
      "orgSlug",
      "phone",
      "startDate",
    ]);
    expect(names(await person({ tab: "onboarding" }), 'name="stepId"')).toEqual([
      "done",
      "membershipId",
      "orgSlug",
      "stepId",
    ]);
    const q = await person({ tab: "qualifications" });
    for (const f of ["provider", "dueOn", "issuer", "issuedOn", "expiresOn", "level", "skillId"])
      expect(fields(q)).toContain(f);
  });
});

describe("Payroll and workforce reports", () => {
  it("nothing about pay is read before two-step sign-in", async () => {
    expect(await page(import("./staff/pay/page"))).toContain("/verify?next=");
    const report = await page(import("./staff/reports/page"), { report: "payChanges" });
    expect(words(report)).toContain("Pay figures need two-step sign-in.");
    for (const read of ["pay_current", "pay_rate_changes", "labour_cost_breakdown"])
      expect(h.reads).not.toContain(read);
  });

  it("the payroll form is a tab, its old address still opens it, and rates are not read there", async () => {
    h.aal = "aal2";
    const rates = await page(import("./staff/pay/page"));
    expect(words(rates)).toContain("Anna Nowak");
    expect(h.reads).toContain("pay_current");
    h.reads = [];
    const addresses: Record<string, string>[] = [
      { view: "payroll" },
      { run: "1", from: "2026-12-01", to: "2026-12-20" },
    ];
    for (const sp of addresses)
      expect(names(await page(import("./staff/pay/page"), sp), 'name="run"')).toEqual([
        "from",
        "location",
        "run",
        "to",
      ]);
    expect(h.reads).not.toContain("pay_current");
  });

  it("the payroll checks lead to Timesheets only for someone who may open them", async () => {
    h.aal = "aal2";
    h.db = { payroll_checks: { data: [] }, payroll_export: { data: [] } };
    const sp = { run: "1", from: "2026-12-01", to: "2026-12-20" };
    expect(await page(import("./staff/pay/page"), sp)).toContain('href="/app/x/rota/timesheets"');
    h.perms = ["staff.view", "pay.manage"];
    const without = await page(import("./staff/pay/page"), sp);
    expect(without).not.toContain("rota/timesheets");
    expect(words(without)).toContain(messages.hr.checks.fixByOthers);
  });

  it("one report at a time from a list of only what the person may open", async () => {
    const reports = (sp?: Record<string, string>) => page(import("./staff/reports/page"), sp);
    const first = await reports({ from: "2026-12-01", to: "2026-12-20" });
    expect(names(first, 'name="report"')).toEqual(["from", "report", "to"]);
    expect(first).toContain('value="2026-12-01"');
    expect(words(first)).toContain("Use with care");
    expect(words(await reports({ report: "leave" }))).toContain(
      "Calculated by Taventra; check with your payroll provider.",
    );
    h.perms = ["staff.view", "rota.manage"];
    const limited = await reports({ report: "payChanges" });
    expect(limited).not.toContain('value="payChanges"');
    expect(limited).not.toContain('value="cost"');
  });

  it("pay changes are read, and so logged, only when that report is open", async () => {
    h.aal = "aal2";
    await page(import("./staff/reports/page"));
    expect(h.reads).not.toContain("pay_rate_changes");
    await page(import("./staff/reports/page"), { report: "payChanges" });
    expect(h.reads).toContain("pay_rate_changes");
  });
});

describe("HR documents", () => {
  const list = () => page(import("./staff/documents/page"));
  const doc = (over: object) => ({
    id: "d",
    uploaded_at: "2026-01-05T10:00:00Z",
    check_again_on: null,
    checked_on: null,
    ...over,
  });

  it("asks for two-step sign-in first, and reads nothing before it", async () => {
    expect(await list()).toContain("/verify?next=");
    expect(h.reads).not.toContain("hr_documents_overview");
    h.perms = ["staff.view", "staff.manage", "people.manage"];
    await expect(list()).rejects.toThrow();
  });

  it("says what is missing and links to the person, never that somebody may work", async () => {
    h.aal = "aal2";
    h.db = {
      hr_documents_overview: {
        data: [
          { membership_id: P1, name: "Anna Nowak", employment_type: null, documents: [] },
          {
            membership_id: "p2",
            name: "Rhys Lewis",
            employment_type: "full_time",
            documents: [doc({ kind: "right_to_work" }), doc({ id: "c", kind: "contract" })],
          },
          { membership_id: "p3", name: "Kofi Agency", employment_type: "agency", documents: [] },
        ],
      },
    };
    const html = await list();
    expect(words(html)).toContain("Missing or due 1");
    expect(words(html)).toContain("Both missing");
    expect(words(html)).toContain("Right-to-work check date: Not recorded");
    expect(words(html)).toContain("the agency usually holds these");
    expect(html).toContain(`/app/x/staff/${P1}?tab=pay#documents`);
    expect(words(html)).not.toMatch(/legal to work|allowed to work/i);
  });
});

describe("Joiners and leavers", () => {
  const list = (sp?: Record<string, string>) => page(import("./staff/joiners-leavers/page"), sp);
  const person = (over: object) => ({
    membership_id: P1,
    full_name: "Anna Nowak",
    status: "active",
    starts_on: "2020-01-05",
    ends_on: null,
    reason: null,
    ...over,
  });

  it("lists who is leaving with the reason, and opens the dates form of Settings, People", async () => {
    h.db = {
      member_dates_list: {
        data: [
          person({ ends_on: "2099-01-31", reason: "new_job" }),
          person({ membership_id: "p2", full_name: "Rhys Lewis" }),
        ],
      },
    };
    const html = await list();
    expect(words(html)).toContain("Last day 31/01/2099 · Reason: Another job");
    expect(names(html, 'name="person"')).toEqual(["person"]);
    expect(html).not.toContain('name="endsOn"');
    expect(names(await list({ person: P1 }), 'name="endsOn"')).toEqual([
      "endNow",
      "endsOn",
      "membershipId",
      "orgSlug",
      "reason",
      "startsOn",
    ]);
    expect(words(await list({ person: "p9" }))).toContain("You can't set this person's dates");
  });

  it("is only for people who may set the dates", async () => {
    h.perms = ["staff.view", "staff.manage"];
    await expect(list()).rejects.toThrow();
    expect(h.reads).not.toContain("member_dates_list");
  });
});

describe("Staff turnover", () => {
  const joiners = () => page(import("./staff/reports/page"), { report: "joiners" });
  it("shows a rate with its definition, and none for a small team", async () => {
    h.db = {
      staff_turnover: { data: { headcount_start: 20, headcount_end: 24, leavers: 3 } },
    };
    expect(words(await joiners())).toMatch(/13\.6% · 3 people left.*divided by the average/);
    h.db = { staff_turnover: { data: { headcount_start: 4, headcount_end: 4, leavers: 1 } } };
    const small = words(await joiners());
    expect(small).toContain("1 person left");
    expect(small).toContain("No percentage is shown for fewer than 5 people.");
    expect(small).not.toMatch(/\d% ·/);
  });
});
