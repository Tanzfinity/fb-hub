import { beforeEach, describe, expect, it } from "vitest";
import { ID, page, view } from "@/test/page-mocks";
import messages from "@/messages/en-GB.json";
import { across, forms, links, words } from "@/test/controls";

/**
 * Rooms pages after the clean-up (design 2026-12-23, section 7): forms opened from a tab, a row or
 * a button are all still there and send the same fields.
 */
const AT = "2026-12-22T10:00:00Z";
const room = {
  id: ID(10),
  location_id: ID(1),
  department_id: null,
  room_type_id: ID(20),
  number: "101",
  floor: "1",
  zone: null,
  archived_at: null,
};
const status = {
  room_id: ID(10),
  occupancy: "vacant",
  cleanliness: "clean",
  service: "in_service",
  priority: 1,
  assigned_to: null,
  note: null,
  current_run_id: null,
  current_run_kind: null,
  service_job_id: ID(70),
  last_cleaned_at: AT,
  last_inspected_at: null,
};
const type = {
  id: ID(20),
  location_id: ID(1),
  name: "Double",
  clean_template_id: null,
  inspect_template_id: null,
  standard_minutes: 30,
  archived_at: null,
};
const item = {
  id: ID(30),
  location_id: ID(1),
  room_id: null,
  description: "Black umbrella",
  category: "other",
  status: "held",
  found_at: AT,
  found_by: null,
  storage_location: "Reception",
  dispose_after: "2020-01-01",
  closed_at: null,
  closed_by: null,
  close_note: null,
};

beforeEach(() => {
  page.perms = page.modules = null;
  page.tables = {
    hk_rooms: [room],
    hk_room_status: [status],
    hk_room_types: [type],
    hk_lost_items: [item],
    hk_room_events: [
      { id: ID(40), kind: "fault_reported", mt_job_id: ID(71), at: AT, note: "Dripping tap" },
    ],
  };
});

describe("one room", () => {
  const show = async () => {
    const { default: Page } = await import("./rooms/[roomId]/page");
    return view(Page, { roomId: ID(10) });
  };

  it("keeps every form and link", async () => {
    const html = await show();
    expect(across([html], forms)).toMatchInlineSnapshot(`
      [
        "orgSlug=x roomId=00000000-0000-4000-8000-000000000010 clientId title details priority outOfOrder",
        "orgSlug=x roomId=00000000-0000-4000-8000-000000000010 occupancy",
        "orgSlug=x roomId=00000000-0000-4000-8000-000000000010 passed=0 clientId note",
        "orgSlug=x roomId=00000000-0000-4000-8000-000000000010 passed=1 clientId",
        "orgSlug=x roomId=00000000-0000-4000-8000-000000000010 service note",
        "orgSlug=x roomIds=00000000-0000-4000-8000-000000000010 assignee priority",
      ]
    `);
    expect(links(html)).toMatchInlineSnapshot(`
      [
        "/app/x/housekeeping",
        "/app/x/maintenance/00000000-0000-4000-8000-000000000070",
        "/app/x/maintenance/00000000-0000-4000-8000-000000000071",
      ]
    `);
  });

  it("offers the next cleaning step for a dirty room, and only that", async () => {
    page.tables.hk_room_status = [{ ...status, cleanliness: "dirty" }];
    const html = await show();
    expect(words(html)).toContain("Start cleaning");
    expect(words(html)).not.toContain("Pass inspection");
  });

  it("shows no forms to someone who may only look", async () => {
    page.perms = ["housekeeping.view"];
    expect(forms(await show())).toEqual([]);
  });
});

describe("one lost item", () => {
  const show = async () => {
    const { default: Page } = await import("./lost/[itemId]/page");
    return view(Page, { itemId: ID(30) });
  };

  it("keeps the outcome, disposal and owner forms", async () => {
    const html = await show();
    expect(across([html], forms)).toMatchInlineSnapshot(`
      [
        "orgSlug=x itemId=00000000-0000-4000-8000-000000000030 name contact",
        "orgSlug=x itemId=00000000-0000-4000-8000-000000000030 note status=claimed status=returned status=handed_to_police",
        "orgSlug=x itemId=00000000-0000-4000-8000-000000000030 status=disposed note",
      ]
    `);
    expect(words(html)).toContain("Past date");
  });

  it("keeps the owner's details and disposal from people without those permissions", async () => {
    page.tables.hk_lost_owner = [{ owner_name: "Sam Secret", owner_contact: "0700" }];
    expect(await show()).toContain("Sam Secret");
    page.perms = ["housekeeping.view", "housekeeping.clean"];
    const html = await show();
    expect(forms(html)).toEqual([]);
    expect(html).not.toContain("Sam Secret");
  });
});

describe("rooms set-up", () => {
  const show = async (searchParams = {}) => {
    const { default: Page } = await import("./setup/page");
    return view(Page, {}, searchParams);
  };

  it("keeps every form over its three tabs, the add forms opened from the button", async () => {
    const views = [
      await show(),
      await show({ tab: "types", new: "1" }),
      await show({ tab: "rooms", new: "1" }),
    ];
    expect(across(views, forms)).toMatchInlineSnapshot(`
      [
        "orgSlug=x locationId=00000000-0000-4000-8000-000000000001 inspectionRequired occupancyByView checkInTime lostKeepDays",
        "orgSlug=x locationId=00000000-0000-4000-8000-000000000001 name minutes cleanTemplateId inspectTemplateId",
        "orgSlug=x locationId=00000000-0000-4000-8000-000000000001 numbers roomTypeId departmentId floor zone",
      ]
    `);
    expect(across(views, links)).toMatchInlineSnapshot(`
      [
        "/app/x/housekeeping",
        "/app/x/housekeeping/assign",
        "/app/x/housekeeping/lost",
        "/app/x/housekeeping/setup",
        "/app/x/housekeeping/setup/rooms/00000000-0000-4000-8000-000000000010",
        "/app/x/housekeeping/setup/types/00000000-0000-4000-8000-000000000020",
      ]
    `);
    expect(forms(await show({ tab: "types" }))).toEqual([]);
    expect(await show({ tab: "types" })).toContain("setup?tab=types&amp;new=1");
  });
});

describe("someone placed at no property", () => {
  it("is told so on Assign rooms, not that the page does not exist", async () => {
    page.nowhere = true;
    try {
      const html = await view((await import("./assign/page")).default as never);
      expect(html).toContain(messages.housekeeping.noProperty);
      expect(html).toContain("<h1");
    } finally {
      page.nowhere = false;
    }
  });
});
