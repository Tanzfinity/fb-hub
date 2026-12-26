import { beforeEach, describe, expect, it, vi } from "vitest";
import { ID, page, view } from "@/test/page-mocks";
import { forms, words } from "@/test/controls";
import messages from "@/messages/en-GB.json";

/**
 * Somebody who works at another property, added to this one by its manager: found by name and job,
 * marked as from elsewhere, and only their work here can be changed (owner, 26/12/2026).
 */
vi.mock("@/lib/env", () => ({ publicEnv: { siteUrl: "https://example.test" } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const m = messages.settings.people;
const HERE = ID(1);
const THERE = ID(2);
const role = { id: ID(50), name: "Team member", key: "team_member", rank: 10 };
const place = (location_id: string, added_from_elsewhere: boolean, n: number) => ({
  id: ID(n),
  membership_id: ID(20),
  location_id,
  department_id: null,
  job_position_id: null,
  is_main_department: false,
  added_from_elsewhere,
});

beforeEach(() => {
  page.calls = [];
  page.aal = "aal2";
  page.modules = null;
  page.perms = ["people.view", "people.manage", "departments.access_all"];
  page.tables = {
    memberships: [
      {
        id: ID(20),
        user_id: ID(30),
        role_id: role.id,
        status: "active",
        deleted_at: null,
        joined_at: "2026-01-01T00:00:00Z",
        starts_on: "2022-01-10",
        ends_on: null,
      },
    ],
    profiles: [{ id: ID(30), full_name: "Jo Bloggs", preferred_name: null }],
    roles: [role],
    locations: [{ id: HERE, name: "Oakmere House" }],
    departments: [],
    staff_emails: [{ membership_id: ID(20), email: "jo@example.com" }],
    people_at_other_properties: [
      { membership_id: ID(21), full_name: "Sam Reed", job: "Waiter", properties: ["Harbour"] },
    ],
  };
});

const list = async (at: Record<string, string> = {}) =>
  view((await import("./page")).default as never, {}, at);
const person = async (at: Record<string, string> = {}) =>
  view((await import("./[membershipId]/page")).default as never, { membershipId: ID(20) }, at);

describe("adding somebody from another property", () => {
  it("shows name, job and property, and sends who, where and the departments", async () => {
    page.tables.employee_assignments = [place(THERE, false, 40)];
    const html = await list({ new: "other-property" });
    expect(words(html)).toContain("Sam Reed");
    expect(words(html)).toContain("Waiter · Works at Harbour");
    const form = forms(html).find((f) => f.includes("membershipId"));
    expect(form).toContain(`locationId=${HERE}`);
    expect(form).toContain("whole");
  });

  it("searches in the database, and says when there are more than it shows", async () => {
    page.tables.employee_assignments = [place(THERE, false, 40)];
    page.tables.people_at_other_properties = Array.from({ length: 51 }, (_, i) => ({
      membership_id: ID(200 + i),
      full_name: `Sam ${i}`,
      job: "Waiter",
      properties: ["Harbour"],
    }));
    const html = await list({ new: "other-property", find: " sam  " });
    expect(page.calls.filter(([f]) => f === "people_at_other_properties")).toEqual([
      ["people_at_other_properties", expect.objectContaining({ p_search: "sam" })],
    ]);
    expect(html.match(/name="membershipId"/g)).toHaveLength(50);
    expect(html).toMatch(/<input[^>]*name="find"[^>]*value="sam"/);
    expect(words(html)).toContain("The first 50 are shown. Type more of the name to find others.");

    page.tables.people_at_other_properties = [];
    const none = words(await list({ new: "other-property", find: "zz" }));
    expect(none).toContain(m.otherProperty.notFound);
    expect(none).not.toContain("The first 50");
  });

  it("says so when the list cannot be loaded", async () => {
    page.tables.employee_assignments = [place(THERE, false, 40)];
    page.tables.people_at_other_properties = { error: { code: "57014" } };
    const html = await list({ new: "other-property" });
    expect(words(html)).toContain(m.otherProperty.failed);
    expect(words(html)).not.toContain(m.otherProperty.nobody);
  });

  it("is not offered to somebody with access to all properties", async () => {
    page.perms = null;
    page.tables.employee_assignments = [place(THERE, false, 40)];
    expect(await list()).not.toContain("new=other-property");
  });
});

describe("somebody added from another property", () => {
  beforeEach(() => {
    page.tables.employee_assignments = [place(THERE, false, 40), place(HERE, true, 41)];
  });

  it("is marked in the list, without an email address", async () => {
    const html = words(await list());
    expect(html).toContain("Jo Bloggs");
    expect(html).toContain(m.otherProperty.tag);
    expect(html).not.toContain("jo@example.com");
  });

  it("has only their work here on their page", async () => {
    const html = await person();
    expect(words(html)).toContain(m.otherProperty.explainer);
    expect(html).not.toContain("jo@example.com");
    expect(html).not.toContain("requests-export");
    expect(html).not.toContain("10/01/2022");
    expect(html).not.toMatch(/tab=(access|leaving)/);
    for (const tab of ["access", "leaving"])
      expect(forms(await person({ tab })).join()).not.toMatch(/roleId|endsOn|status=/);
    expect(forms(await person({ tab: "departments" })).join()).toContain(`assign_${HERE}`);
  });

  it("is an ordinary member of staff once this is their only property", async () => {
    page.tables.employee_assignments = [place(HERE, true, 41)];
    const html = await person();
    expect(words(html)).not.toContain(m.otherProperty.explainer);
    expect(html).toContain("tab=access");
    expect(html).toContain("jo@example.com");
  });
});
