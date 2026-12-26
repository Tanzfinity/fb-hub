import { beforeEach, describe, expect, it, vi } from "vitest";
import { ID, page, view } from "@/test/page-mocks";
import { across, forms, links, words } from "@/test/controls";
import messages from "@/messages/en-GB.json";

vi.mock("@/core/property-limits", async (orig) => ({
  ...(await orig<object>()),
  propertyLimits: async () => ({ failed: false, limited: new Map(), locations: [] }),
  worksAt: async () => ({ covered: true, failed: false }),
}));

/**
 * Food safety pages after the clean-up (design 2026-12-23, section 7): forms opened from a tab, a
 * row or a button are all still there and send the same fields, and the notices stay.
 */
const m = messages.foodSafety;
const DAY = "2026-12-22";
const AT = `${DAY}T10:00:00Z`;
const task = (n: number, title: string, status: string) => ({
  task_id: ID(n),
  location_id: ID(1),
  title,
  area: "Kitchen",
  status,
  frequency: "daily",
  period_start: DAY,
  period_end: DAY,
  signoff_id: status === "done" ? ID(60) : null,
  signed_by: null,
  signed_at: AT,
  note: null,
});

type Page = { default: (props: never) => Promise<React.ReactNode> };
const show = async (load: Promise<Page>, at: Record<string, string> = {}, params = {}) =>
  view((await load).default, params, at);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(`${DAY}T12:00:00Z`), toFake: ["Date"] });
  page.perms = page.modules = null;
  page.aal = "aal2";
  page.tables = {
    fs_equipment: [
      { id: ID(10), name: "Walk-in", kind: "fridge", min_c: 0, max_c: 5, department_id: null },
      {
        id: ID(11),
        name: "Freezer",
        kind: "freezer",
        min_c: null,
        max_c: -18,
        department_id: null,
      },
    ],
    fs_temperature_logs: [
      {
        id: ID(12),
        equipment_id: ID(10),
        reading_c: 9,
        min_c: 0,
        max_c: 5,
        in_range: false,
        action_taken: "Moved the food",
        note: null,
        recorded_by: null,
        recorded_at: AT,
        photo_path: null,
      },
    ],
    fs_cleaning_schedule: [
      task(20, "Clean the fryer", "due"),
      task(21, "Mop the floor", "missed"),
      task(22, "Descale", "done"),
    ],
    fs_cleaning_tasks: [
      {
        id: ID(20),
        title: "Clean the fryer",
        area: "Kitchen",
        frequency: "daily",
        method: "Hot water",
        chemicals: "D10",
        sop_document_id: null,
      },
    ],
    fs_deliveries: [
      {
        id: ID(30),
        location_id: ID(1),
        supplier_name: "Dairy",
        items: "Milk",
        invoice_ref: "A1",
        chilled_temp_c: 4,
        frozen_temp_c: null,
        packaging_ok: true,
        dates_ok: false,
        outcome: "accepted_with_issue",
        issue: "One pint out of date",
        recorded_by: null,
        recorded_at: AT,
        photo_path: null,
        supplier_status_at_delivery: "suspended",
        unapproved_reason: "Nobody else could deliver",
      },
    ],
    corrective_actions: [
      {
        id: ID(35),
        source_type: "temperature",
        title: "Fridge too warm",
        status: "open",
        resolution: null,
        created_at: AT,
        resolved_at: null,
      },
    ],
    fs_supplier_current: [
      { supplier_id: ID(40), name: "Dairy", status: "approved", review_due_on: null },
    ],
    suppliers: [
      {
        id: ID(40),
        name: "Dairy",
        contact_name: null,
        phone: null,
        email: null,
        address: null,
        archived_at: null,
      },
    ],
    fs_supplier_documents: [
      {
        id: ID(41),
        supplier_id: ID(40),
        doc_type: "certificate",
        title: "SALSA",
        path: "o/x.pdf",
        expires_on: "2020-01-01",
        uploaded_by: null,
        uploaded_at: AT,
      },
    ],
  };
  return () => vi.useRealTimers();
});

/** Client forms that send through an action call have no named fields to list here. */
const named = (html: string) => forms(html).filter(Boolean);

describe("temperatures", () => {
  it("has a reading for every piece of equipment, and the week behind its tab", async () => {
    const html = await show(import("./page"));
    expect(across([html], named)).toMatchInlineSnapshot(`
      [
        "reading",
      ]
    `);
    expect(forms(html)).toHaveLength(2);
    expect(words(html)).toContain(m.disclaimer);
    const week = words(await show(import("./page"), { tab: "recent" }));
    expect(week).toContain("Moved the food");
    expect(week).toContain(m.disclaimer);
  });
});

describe("cleaning", () => {
  const all = () =>
    Promise.all(
      [{}, { tab: "done" }, { tab: "schedule" }, { tab: "schedule", new: "1" }].map((at) =>
        show(import("./cleaning/page"), at as Record<string, string>),
      ),
    );

  it("keeps every sign-off, the schedule and its add form", async () => {
    const html = await all();
    expect(across(html, named)).toMatchInlineSnapshot(`
      [
        "note",
        "orgSlug=x locationId=00000000-0000-4000-8000-000000000001 title area frequency method chemicals",
        "orgSlug=x taskId=00000000-0000-4000-8000-000000000020",
      ]
    `);
    const text = html.map(words).join(" ");
    for (const w of ["Sign off late", "Descale", "Hot water", "Chemicals: D10"])
      expect(text).toContain(w);
  });

  it("lists missed jobs before the ones to do", async () => {
    const [today] = await all();
    expect(today.indexOf("Mop the floor")).toBeLessThan(today.indexOf("Clean the fryer"));
  });

  it("offers no schedule or add form to someone who may only record", async () => {
    page.perms = ["food_safety.record"];
    const html = await all();
    expect(across(html, named).join()).not.toContain("frequency");
    expect(html.map(words).join()).not.toContain(m.cleaning.scheduleDescription);
  });
});

describe("lists with their add form behind a button", () => {
  const both = async (load: () => Promise<Page>) => [
    await show(load()),
    await show(load(), { new: "1" }),
  ];

  it("deliveries", async () => {
    const html = await both(() => import("./deliveries/page"));
    expect(across(html, named)).toMatchInlineSnapshot(`
      [
        "orgSlug=x locationId=00000000-0000-4000-8000-000000000001 clientId supplierId= invoiceRef items chilledTemp packagingOk datesOk outcome issue photoPath=",
      ]
    `);
    for (const w of ["Nobody else could deliver", "One pint out of date", "Ref A1"])
      expect(words(html[0])).toContain(w);
    // Frozen temperatures are logged in the chefs' checks (owner, 26/12/2026); old readings stay.
    expect(words(html.join())).not.toMatch(/frozen/i);
    (page.tables.fs_deliveries as { frozen_temp_c: number | null }[])[0].frozen_temp_c = -19;
    expect(words(await show(import("./deliveries/page")))).toMatch(/Frozen .19/);
  });

  it("equipment", async () => {
    const html = await both(() => import("./equipment/page"));
    expect(across(html, named)).toMatchInlineSnapshot(`
      [
        "orgSlug=x equipmentId=00000000-0000-4000-8000-000000000010",
        "orgSlug=x equipmentId=00000000-0000-4000-8000-000000000010 name kind departmentId minC maxC",
        "orgSlug=x equipmentId=00000000-0000-4000-8000-000000000011",
        "orgSlug=x equipmentId=00000000-0000-4000-8000-000000000011 name kind departmentId minC maxC",
        "orgSlug=x locationId=00000000-0000-4000-8000-000000000001 name kind departmentId minC maxC",
      ]
    `);
    expect(words(html[0])).toContain(m.equipment.limitsNote);
  });

  it("suppliers", async () => {
    const html = await both(() => import("./suppliers/page"));
    expect(across(html, named)).toMatchInlineSnapshot(`
      [
        "orgSlug=x supplierId= name contactName phone email address",
      ]
    `);
    expect(across(html, links)).toMatchInlineSnapshot(`
      [
        "/app/x/food-safety",
        "/app/x/food-safety/cleaning",
        "/app/x/food-safety/deliveries",
        "/app/x/food-safety/equipment",
        "/app/x/food-safety/haccp",
        "/app/x/food-safety/records",
        "/app/x/food-safety/suppliers",
        "/app/x/food-safety/suppliers/00000000-0000-4000-8000-000000000040",
        "/app/x/food-safety/suppliers?status=approved",
        "/app/x/food-safety/suppliers?status=attention",
        "/app/x/food-safety/suppliers?status=conditional",
        "/app/x/food-safety/suppliers?status=not_assessed",
        "/app/x/food-safety/suppliers?status=suspended",
      ]
    `);
  });
});

describe("one supplier", () => {
  it("keeps every form across its tabs", async () => {
    const html = await Promise.all(
      ["details", "documents", "deliveries"].map((tab) =>
        show(import("./suppliers/[supplierId]/page"), { tab }, { supplierId: ID(40) }),
      ),
    );
    expect(across(html, named)).toMatchInlineSnapshot(`
      [
        "orgSlug=x documentId=00000000-0000-4000-8000-000000000041",
        "orgSlug=x supplierId=00000000-0000-4000-8000-000000000040 docType title expiresOn file",
        "orgSlug=x supplierId=00000000-0000-4000-8000-000000000040 laRegistered hygieneRating ratingCheckedOn hasFoodSafetySystem certification certificationExpiresOn products status conditionText reason reviewDueOn notes",
        "orgSlug=x supplierId=00000000-0000-4000-8000-000000000040 name contactName phone email address",
      ]
    `);
    expect(html.map(words).join(" ")).toContain("Reason given: Nobody else could deliver");
  });
});

describe("records for an inspection", () => {
  it("draws every kind of record whichever tab is open, so the printout has them all", async () => {
    for (const tab of ["summary", "cleaning", "actions"]) {
      const html = await show(import("./records/page"), { tab });
      const text = words(html);
      for (const w of [
        "Moved the food",
        "Mop the floor",
        "One pint out of date",
        "Fridge too warm",
      ])
        expect(text).toContain(w);
      expect(text).toContain(m.records.disclaimer);
      // A part hidden on the screen is always there on paper.
      const boxes = [...html.matchAll(/<section[^>]*class="([^"]*)"/g)].map(([, c]) =>
        c.split(" "),
      );
      const hidden = boxes.filter((c) => c.includes("hidden"));
      expect(hidden.length).toBeGreaterThan(3);
      expect(hidden.every((c) => c.includes("print:flex"))).toBe(true);
    }
  });
});
