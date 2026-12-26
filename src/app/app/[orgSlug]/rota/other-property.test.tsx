import { beforeEach, describe, expect, it, vi } from "vitest";
import { ID, page, view } from "@/test/page-mocks";
import { words } from "@/test/controls";
import messages from "@/messages/en-GB.json";

/**
 * People who also work at another property: a manager is told when their days away could not be read,
 * and that the checks do not count hours at other properties (review, 26/12/2026).
 */
vi.mock("@/lib/env", () => ({ publicEnv: { siteUrl: "https://example.test" } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const m = messages.rota;
const DAY = "2027-01-06";
const place = (location_id: string, n: number) => ({
  id: ID(n),
  membership_id: ID(20),
  location_id,
  department_id: null,
  added_from_elsewhere: n === 41,
  is_main_department: false,
});
const shift = {
  id: ID(60),
  membership_id: null,
  location_id: ID(1),
  department_id: null,
  starts_at: `${DAY}T10:00:00Z`,
  ends_at: `${DAY}T16:00:00Z`,
  break_minutes: 0,
  break_start: null,
  role_label: null,
  notes: null,
  status: "draft",
  is_training: false,
  changed_since_publish: false,
  required_skill_id: null,
  published_version: null,
};

beforeEach(() => {
  page.aal = "aal2";
  page.modules = ["rota", "staff"];
  page.perms = ["rota.view", "rota.manage", "departments.access_all"];
  page.tables = {
    memberships: [{ id: ID(20), user_id: ID(30), role_id: ID(50) }],
    profiles: [{ id: ID(30), full_name: "Jo Bloggs", preferred_name: null }],
    roles: [{ id: ID(50), name: "Team member" }],
    // The manager is placed at the property too.
    employee_assignments: [
      place(ID(2), 40),
      place(ID(1), 41),
      { ...place(ID(1), 42), membership_id: ID(91), added_from_elsewhere: false },
    ],
    shifts: [shift],
  };
});
const PAGES = {
  week: () => import("./page"),
  range: () => import("./range/page"),
  print: () => import("./print/page"),
  shift: () => import("./shifts/[shiftId]/page"),
};
const show = async (name: keyof typeof PAGES, at: Record<string, string> = {}) =>
  words(
    await view(
      (await PAGES[name]()).default as never,
      name === "shift" ? { shiftId: ID(60) } : {},
      { week: "2027-01-04", start: DAY, ...at },
    ),
  );

describe("days away of people from another property", () => {
  it.each([
    ["week", {}],
    ["week", { view: "day" }],
    ["range", {}],
    ["print", {}],
    ["shift", {}],
  ] as [keyof typeof PAGES, Record<string, string>][])(
    "%s %j says when they could not be read",
    async (name, at) => {
      expect(await show(name, at)).not.toContain(m.visitorsAwayFailed);
      page.tables.rota_visitors_away = { error: { code: "57014" } };
      expect(await show(name, at)).toContain(m.visitorsAwayFailed);
    },
  );
});

describe("hours at another property", () => {
  it.each([
    ["week", {}],
    ["week", { view: "day" }],
    ["shift", {}],
  ] as [keyof typeof PAGES, Record<string, string>][])(
    "%s %j says that they are not counted, only when there are any",
    async (name, at) => {
      expect(await show(name, at)).toContain(m.hoursElsewhere);
      page.tables.employee_assignments = (
        page.tables.employee_assignments as { location_id: string }[]
      ).filter((a) => a.location_id === ID(1));
      expect(await show(name, at)).not.toContain(m.hoursElsewhere);
    },
  );
});
