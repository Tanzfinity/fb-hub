import { beforeEach, describe, expect, it } from "vitest";
import { ID, page, view } from "@/test/page-mocks";
import { across, forms, links, words } from "@/test/controls";

/**
 * Spa pages after the clean-up (design 2026-12-23, section 7): forms opened from a tab, a row or a
 * button are all still there and send the same fields.
 */
const AT = "2026-12-22T10:00:00Z";
const treatment = (n: number, name: string) => ({
  id: ID(n),
  location_id: ID(1),
  name,
  minutes: 60,
  needs_consultation: true,
  needs_therapist: true,
  external_code: "MAS",
  price_pence: 6000,
  vat_rate_bp: 2000,
  turnover_minutes: null,
  room_kinds: [],
  gender_option: false,
  couples: false,
  online: false,
  archived_at: null,
});
const room = {
  id: ID(10),
  location_id: ID(1),
  name: "Treatment room 1",
  kind: "treatment",
  capacity: 1,
  archived_at: null,
};

const IMPORT = `orgSlug=x locationId=${ID(1)}`;

type Page = { default: (props: never) => Promise<React.ReactNode> };
const show = async (load: Promise<Page>, at: Record<string, string> = {}, params = {}) =>
  view((await load).default, params, at);

beforeEach(() => {
  page.perms = page.modules = null;
  page.aal = "aal2";
  page.tables = {
    spa_rooms: [room],
    spa_treatments: [treatment(20, "Massage"), treatment(21, "Facial")],
    spa_settings: [
      {
        location_id: ID(1),
        department_id: null,
        consult_idle_minutes: 10,
        consult_enabled: false,
        consult_retention_months: 24,
        dpia_signed_off_at: null,
        default_turnover_minutes: 10,
        guest_retention_months: 24,
        online_slug: "oakmere",
      },
    ],
    spa_therapist_treatments: [{ membership_id: ID(30), treatment_id: ID(20) }],
    memberships: [
      { id: ID(30), user_id: ID(40) },
      { id: ID(31), user_id: ID(41) },
    ],
    profiles: [
      { id: ID(40), full_name: "Isla Hart" },
      { id: ID(41), full_name: "Noah Reed" },
    ],
    spa_equipment: [
      { id: ID(50), location_id: ID(1), name: "Hot stones", quantity: 2, archived_at: null },
    ],
    spa_closures: [{ id: ID(51), location_id: ID(1), on_date: "2026-12-25", reason: "Christmas" }],
    spa_packages: [
      {
        id: ID(52),
        location_id: ID(1),
        name: "Day of calm",
        price_pence: 9000,
        vat_rate_bp: 2000,
        archived_at: null,
      },
    ],
    spa_package_items: [{ package_id: ID(52), treatment_id: ID(20), sort: 1 }],
    spa_vouchers: [
      {
        id: ID(53),
        code: "ABCD2345",
        kind: "amount",
        amount_pence: 5000,
        balance_pence: 5000,
        treatment_id: null,
        expires_on: "2099-01-01",
        status: "active",
        location_id: null,
        buyer_name: "Sam Buyer",
        voided_reason: null,
        issued_at: AT,
      },
    ],
    spa_waitlist: [
      {
        id: ID(54),
        location_id: ID(1),
        on_date: "2026-12-26",
        guest_name: "Guest A",
        treatment_id: ID(20),
        package_id: null,
        earliest: null,
        latest: null,
        status: "open",
      },
    ],
    integration_connections: [
      { id: ID(55), provider: "test", status: "active", last_synced_at: AT },
    ],
    departments: [{ id: ID(56), name: "Spa" }],
  };
});

describe("spa set-up", () => {
  const views = async (at: Record<string, string>[]) =>
    Promise.all(at.map((q) => show(import("./setup/page"), q)));

  it("keeps every form across its tabs", async () => {
    const all = await views([
      {},
      { tab: "rooms", new: "room" },
      { tab: "rooms", new: "equipment" },
      { tab: "hours", new: "closure" },
      { tab: "booking" },
      { tab: "consultations" },
    ]);
    // The booking system's import came here from the diary (its own test below).
    const kept = across(all, forms).filter((f) => f !== IMPORT);
    expect(kept).toMatchInlineSnapshot(`
      [
        "orgSlug=x closureId=00000000-0000-4000-8000-000000000051",
        "orgSlug=x locationId=00000000-0000-4000-8000-000000000001 date reason",
        "orgSlug=x locationId=00000000-0000-4000-8000-000000000001 departmentId idleMinutes",
        "orgSlug=x locationId=00000000-0000-4000-8000-000000000001 enabled=1 retentionMonths dpiaSignedOff",
        "orgSlug=x locationId=00000000-0000-4000-8000-000000000001 equipmentId=00000000-0000-4000-8000-000000000050 name quantity archived",
        "orgSlug=x locationId=00000000-0000-4000-8000-000000000001 form=consent title body",
        "orgSlug=x locationId=00000000-0000-4000-8000-000000000001 form=consult questions",
        "orgSlug=x locationId=00000000-0000-4000-8000-000000000001 name kind",
        "orgSlug=x locationId=00000000-0000-4000-8000-000000000001 name quantity",
        "orgSlug=x locationId=00000000-0000-4000-8000-000000000001 opens-1 closes-1 opens2-1 closes2-1 opens-2 closes-2 opens2-2 closes2-2 opens-3 closes-3 opens2-3 closes2-3 opens-4 closes-4 opens2-4 closes2-4 opens-5 closes-5 opens2-5 closes2-5 opens-6 closes-6 opens2-6 closes2-6 opens-7 closes-7 opens2-7 closes2-7",
        "orgSlug=x locationId=00000000-0000-4000-8000-000000000001 roomId=00000000-0000-4000-8000-000000000010 name kind archived",
        "orgSlug=x locationId=00000000-0000-4000-8000-000000000001 turnover retentionMonths",
        "orgSlug=x roomId=00000000-0000-4000-8000-000000000010 capacity",
      ]
    `);
  });

  it("asks for two-step sign-in once, where consultations are switched and their log is read", async () => {
    page.aal = "aal1";
    const [general, consult] = await views([{}, { tab: "consultations" }]);
    expect(general).not.toContain("[TWO-STEP SIGN-IN]");
    expect(consult.split("[TWO-STEP SIGN-IN]")).toHaveLength(2);
    expect(forms(consult).join()).not.toContain("retentionMonths");
    expect(words(consult)).toContain("Consultation log (last 30 days)");
  });
});

describe("spa diary", () => {
  const diary = (at: Record<string, string> = {}) => show(import("./diary/page"), at);

  it("keeps the booking system's import, now in set-up, for the same people", async () => {
    const setup = () => show(import("./setup/page"));
    expect(forms(await diary())).not.toContain(IMPORT);
    expect(forms(await setup())).toContain(IMPORT);
    page.perms = ["spa.view", "spa.manage"];
    expect(forms(await setup())).not.toContain(IMPORT);
  });

  it("opens the booking form from its button, a prefilled link or a free time", async () => {
    page.tables.locations = [
      {
        spa_blocks: [],
        spa_rooms: [room],
        spa_treatments: [treatment(20, "Massage")],
        spa_opening_hours: [],
        spa_closures: [],
      },
    ];
    const booking = (html: string) => html.includes('id="spa-book"');
    expect(booking(await diary())).toBe(false);
    const opens: Record<string, string>[] = [
      { book: "1" },
      { start: "10:00" },
      { therapist: ID(30) },
      { free: ID(20) },
    ];
    for (const at of opens) expect(booking(await diary(at))).toBe(true);
    page.perms = ["spa.view"];
    expect(booking(await diary({ book: "1" }))).toBe(false);
  });
});

describe("spa treatments", () => {
  it("keeps the treatment forms, and the add form behind its button", async () => {
    const html = [
      await show(import("./treatments/page")),
      await show(import("./treatments/page"), { new: "1" }),
    ];
    // Who does what is one form now (who-does-what.test.ts proves what it sends).
    expect(across(html, forms).filter((f) => !f.includes("membershipId"))).toMatchInlineSnapshot(`
      [
        "orgSlug=x locationId=00000000-0000-4000-8000-000000000001 name minutes code needsConsultation",
        "orgSlug=x locationId=00000000-0000-4000-8000-000000000001 treatmentId=00000000-0000-4000-8000-000000000020 name minutes code needsConsultation archived",
        "orgSlug=x locationId=00000000-0000-4000-8000-000000000001 treatmentId=00000000-0000-4000-8000-000000000021 name minutes code needsConsultation archived",
        "orgSlug=x treatmentId=00000000-0000-4000-8000-000000000020 price vat guests turnover category description roomKinds equipmentId equipmentUnits needsTherapist online",
        "orgSlug=x treatmentId=00000000-0000-4000-8000-000000000021 price vat guests turnover category description roomKinds equipmentId equipmentUnits needsTherapist online",
      ]
    `);
  });

  it("shows therapists first and everybody else in one closed row, with one Save", async () => {
    const html = words(await show(import("./treatments/page"), { tab: "who" }));
    expect(html.indexOf("Isla Hart")).toBeLessThan(html.indexOf("Everybody else"));
    expect(html.indexOf("Everybody else")).toBeLessThan(html.indexOf("Noah Reed"));
    expect(html.match(/Save who does what/g)).toHaveLength(1);
  });

  it("never offers who does what from a list that did not load", async () => {
    page.tables.spa_therapist_treatments = { error: { code: "57014" } };
    const html = words(await show(import("./treatments/page"), { tab: "who" }));
    expect(html).not.toContain("Save who does what");
    expect(html).toContain("Some spa details could not be loaded.");
  });
});

describe("lists with their add form behind a button", () => {
  it("packages", async () => {
    const html = [
      await show(import("./packages/page")),
      await show(import("./packages/page"), { new: "1" }),
    ];
    expect(across(html, forms)).toMatchInlineSnapshot(`
      [
        "orgSlug=x locationId=00000000-0000-4000-8000-000000000001 name price vat items description inclusions online",
        "orgSlug=x locationId=00000000-0000-4000-8000-000000000001 packageId=00000000-0000-4000-8000-000000000052 name price vat items description inclusions online archived",
      ]
    `);
  });

  it("vouchers", async () => {
    const html = [
      await show(import("./vouchers/page")),
      await show(import("./vouchers/page"), { new: "1" }),
    ];
    expect(across(html, forms)).toMatchInlineSnapshot(`
      [
        "orgSlug=x code",
        "orgSlug=x kind locationId value treatmentId expiresOn purpose buyerName paid price paidOn paidBy",
        "orgSlug=x voucherId=00000000-0000-4000-8000-000000000053 reason",
        "orgSlug=x voucherId=00000000-0000-4000-8000-000000000053 was={&quot;paid_pence&quot;:null,&quot;paid_on&quot;:null,&quot;paid_by&quot;:null} paid price paidOn paidBy",
      ]
    `);
  });

  it("waiting list", async () => {
    const html = [
      await show(import("./waitlist/page")),
      await show(import("./waitlist/page"), { new: "1" }),
    ];
    expect(across(html, forms)).toMatchInlineSnapshot(`
      [
        "orgSlug=x locationId=00000000-0000-4000-8000-000000000001 guestName date item earliest latest guestEmail guestPhone notes",
        "orgSlug=x waitlistId=00000000-0000-4000-8000-000000000054 status=booked",
        "orgSlug=x waitlistId=00000000-0000-4000-8000-000000000054 status=closed",
        "orgSlug=x waitlistId=00000000-0000-4000-8000-000000000054 status=offered",
      ]
    `);
    expect(across(html, links)).toMatchInlineSnapshot(`
      [
        "/app/x/spa",
        "/app/x/spa/bookings",
        "/app/x/spa/diary",
        "/app/x/spa/my-day",
        "/app/x/spa/packages",
        "/app/x/spa/setup",
        "/app/x/spa/treatments",
        "/app/x/spa/vouchers",
        "/app/x/spa/waitlist",
        "/app/x/spa/waitlist?show=all",
      ]
    `);
  });

  it("show no forms to someone who may only look", async () => {
    page.perms = ["spa.view"];
    expect(forms(await show(import("./waitlist/page"), { new: "1" }))).toEqual([]);
  });
});

describe("a booking's address", () => {
  it("by its id, as older notifications have it, goes to its reference", async () => {
    page.tables = { spa_bookings: [{ ref: "SPA-NH9RM" }] };
    const open = view((await import("./bookings/[ref]/page")).default as never, { ref: ID(7) });
    await expect(open).rejects.toThrow("REDIRECT /app/x/spa/bookings/SPA-NH9RM");
    page.tables = { spa_bookings: [] };
    const none = view((await import("./bookings/[ref]/page")).default as never, { ref: ID(7) });
    await expect(none).rejects.toThrow("NOT_FOUND");
  });
});
