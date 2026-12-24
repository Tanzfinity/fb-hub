import { beforeEach, describe, expect, it, vi } from "vitest";
import { ID, page, view } from "@/test/page-mocks";
import { across, forms, links, words } from "@/test/controls";
import messages from "@/messages/en-GB.json";

/**
 * Regulatory pages after the clean-up (design 2026-12-23, section 7): every form and link that was
 * on a page is still there and sends the same fields, and no legal sentence is lost.
 */
const m = messages.regulatory;
const DAY = "2026-12-22";
const AT = `${DAY}T10:00:00Z`;

type Page = { default: (props: never) => Promise<React.ReactNode> };
const show = async (load: Promise<Page>, at: Record<string, string> = {}, params = {}) =>
  view((await load).default, params, at);
const named = (html: string) => forms(html).filter(Boolean);
const has = (html: string, ...sentences: string[]) => {
  const text = words(html);
  for (const s of sentences) expect(text).toContain(s);
};

const licence = {
  id: ID(20),
  location_id: ID(1),
  type: "premises",
  reference: "PL-1",
  issuing_authority: "The council",
  holder_membership_id: null,
  holder_name: "J Smith",
  granted_on: "2020-01-02",
  expires_on: "2026-12-01",
  next_date_on: null,
  next_date_kind: null,
  status: "active",
  item_ids: [ID(10)],
  file_path: "o/l.pdf",
  notes: "Framed by the door",
};
const item = {
  id: ID(10),
  title: "Licensing Act 2003",
  canonical_url: "https://www.legislation.gov.uk/ukpga/2003/17",
  authority: "legislation.gov.uk",
  doc_type: "legislation",
  status: "verified",
  jurisdictions: ["england"],
  categories: ["licensing"],
  published_at: "2003-07-10",
  effective_from: null,
  first_seen_at: AT,
  updated_at: AT,
  in_library: true,
  withdrawn_at: null,
  changes_not_applied: true,
  simulated: true,
  current_version_id: ID(12),
};

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(`${DAY}T12:00:00Z`), toFake: ["Date"] });
  page.perms = page.modules = null;
  page.tables = {
    reg_dashboard: [
      {
        category: "licensing",
        item_id: ID(10),
        title: item.title,
        authority: item.authority,
        doc_type: null,
        status: "detected",
        published_at: null,
        first_seen_at: AT,
        latest_version_at: AT,
        version_count: 1,
        canonical_url: item.canonical_url,
        jurisdictions: ["england"],
      },
    ],
    reg_sources: [
      {
        id: ID(13),
        name: "legislation.gov.uk feed",
        status: "working",
        categories: ["licensing", "food_safety"],
        last_success_at: AT,
      },
    ],
    reg_library_counts: [{ category: "licensing", documents: 3 }],
    reg_items: [item],
    reg_item_versions: [
      { id: ID(12), version_no: 2, retrieved_at: AT, change_kind: "amended", changes: null },
    ],
    reg_version_sections: [
      { anchor: "section 1", heading: "Section 1", body: "Sale by retail" },
      { anchor: "section 2", heading: "Section 2", body: "Clubs" },
    ],
    reg_sightings: [{ source_id: ID(13), entry_url: item.canonical_url, seen_at: AT }],
    reg_events: [{ kind: "library_added", created_at: AT }],
    reg_assessments: [
      {
        id: ID(14),
        location_id: ID(1),
        status: "action_required",
        area_keys: [],
        department_kinds: [],
        notes: "Train the bar team",
        decided_at: AT,
      },
    ],
    reg_verifications: [{ version_id: ID(12), decision: "verified", created_at: AT }],
    reg_obligations: [
      {
        id: ID(15),
        item_id: ID(10),
        requirement: "Show the summary of the licence",
        status: "action_required",
        review_due: "2027-01-10",
        responsible_role: null,
        jurisdictions: ["england"],
        effective_from: null,
        evidence_expected: null,
        review_frequency: "annual",
      },
    ],
    reg_control_links: [
      { obligation_id: ID(15), condition_id: ID(21), kind: "sop", ref_id: ID(16) },
    ],
    sop_documents: [
      { id: ID(16), title: "Bar rules" },
      { id: ID(17), title: "Refusing a sale" },
    ],
    reg_licences: [licence, { ...licence, id: ID(22), reference: "PL-2", expires_on: null }],
    reg_licence_conditions: [
      { id: ID(21), number: "Annex 2.1", text: "CCTV runs all day", obligation_id: null },
    ],
  };
  return () => vi.useRealTimers();
});

describe("regulatory intelligence", () => {
  it("has every area, its newest items and when it was last checked", async () => {
    const html = await show(import("./page"));
    expect(links(html)).toMatchInlineSnapshot(`
      [
        "/app/x/regulatory",
        "/app/x/regulatory/accessibility",
        "/app/x/regulatory/consumer",
        "/app/x/regulatory/data_protection",
        "/app/x/regulatory/employment",
        "/app/x/regulatory/environment",
        "/app/x/regulatory/fire_safety",
        "/app/x/regulatory/food_safety",
        "/app/x/regulatory/health_safety",
        "/app/x/regulatory/industry_guidance",
        "/app/x/regulatory/licensing",
        "/app/x/regulatory/other",
        "/app/x/regulatory/settings",
      ]
    `);
    has(html, item.title, m.unverified, m.card.notMonitored, "22/12/2026", m.card.opensInNewTab);
    has(html, m.notLegalAdvice, m.licence);
    // Areas open in a new tab, as the spec asks.
    expect(html).toMatch(
      /<a [^>]*target="_blank"[^>]*href="\/app\/x\/regulatory\/licensing"|<a [^>]*href="\/app\/x\/regulatory\/licensing"[^>]*target="_blank"/,
    );
  });

  it("links the library and the licences, and Martyn's Law only for those who may see it", async () => {
    const library = await show(import("./page"), { tab: "library" });
    expect(library).toContain('href="/app/x/regulatory/licensing?tab=library"');
    has(library, "3 documents in force", m.notLegalAdvice, m.licence);
    const mine = await show(import("./page"), { tab: "licences" });
    expect(links(mine)).toContain("/app/x/regulatory/licences");
    expect(links(mine)).toContain("/app/x/regulatory/martyns-law");
    page.perms = ["regulatory.view"];
    expect(links(await show(import("./page"), { tab: "licences" }))).not.toContain(
      "/app/x/regulatory/martyns-law",
    );
  });
});

describe("one area", () => {
  it("keeps its filters, documents, obligations and licences link", async () => {
    const html = await Promise.all(
      ["library", "updates", "obligations", "licences"].map((tab) =>
        show(import("./[category]/page"), { tab }, { category: "licensing" }),
      ),
    );
    expect(across(html, named)).toMatchInlineSnapshot(`
      [
        "tab=library q nation type",
        "tab=updates q nation type",
      ]
    `);
    expect(across(html, links)).toMatchInlineSnapshot(`
      [
        "/app/x/regulatory",
        "/app/x/regulatory/item/00000000-0000-4000-8000-000000000010",
        "/app/x/regulatory/licences",
      ]
    `);
    has(html[0], "legislation.gov.uk", "Published 10/07/2003", "Verified");
    has(html[2], "Show the summary of the licence", "Review by 10/01/2027", "Action required");
    for (const h of html) has(h, m.notLegalAdvice, m.licence);
  });
});

describe("one document", () => {
  const open = () => show(import("./item/[id]/page"), {}, { id: ID(10) });

  it("keeps the decision, duty and check forms and the official link", async () => {
    const html = await open();
    expect(named(html).sort()).toMatchInlineSnapshot(`
      [
        "orgSlug=x itemId=00000000-0000-4000-8000-000000000010 id=00000000-0000-4000-8000-000000000015 requirement responsibleRole reviewFrequency effectiveFrom reviewDue status evidenceExpected jurisdictions",
        "orgSlug=x itemId=00000000-0000-4000-8000-000000000010 locationId status areas notes",
        "orgSlug=x itemId=00000000-0000-4000-8000-000000000010 requirement responsibleRole reviewFrequency effectiveFrom reviewDue evidenceExpected jurisdictions",
        "orgSlug=x obligationId=00000000-0000-4000-8000-000000000015 kind=sop refId=00000000-0000-4000-8000-000000000016 on=0",
        "orgSlug=x obligationId=00000000-0000-4000-8000-000000000015 on=1 choice",
      ]
    `);
    expect(links(html)).toMatchInlineSnapshot(`
      [
        "#reg-section-1",
        "#reg-section-2",
        "/app/x/regulatory/licensing",
        "https://www.legislation.gov.uk/ukpga/2003/17",
      ]
    `);
  });

  it("shows every notice, fact and part of the record", async () => {
    const html = await open();
    has(
      html,
      m.item.simulated,
      m.item.changesNotApplied,
      m.assess.hint,
      m.notLegalAdvice,
      m.licence,
    );
    has(html, "Sale by retail", "Train the bar team", "Bar rules", "Retrieved 22/12/2026");
    has(html, m.item.versionsTitle, "Version 2", "Amended");
    has(html, m.item.verificationTitle, m.item.sightingsTitle, "legislation.gov.uk feed");
    has(html, m.item.historyTitle, m.item.eventKinds.library_added);
  });

  it("takes no decision on a document that is not verified", async () => {
    page.tables.reg_items = [{ ...item, status: "detected" }];
    const html = await open();
    has(html, m.assess.notVerifiedYet, m.unverified);
    expect(named(html).join()).not.toContain("requirement");
  });

  it("offers no form to somebody who may only read", async () => {
    page.perms = ["regulatory.view"];
    expect(named(await open())).toEqual([]);
  });
});

describe("licences", () => {
  it("lists every licence with its next date, and keeps the add form", async () => {
    const html = [
      await show(import("./licences/page")),
      await show(import("./licences/page"), { new: "1" }),
    ];
    expect(across(html, named)).toMatchInlineSnapshot(`
      [
        "orgSlug=x type locationId reference issuingAuthority holderMembershipId holderName grantedOn expiresOn nextDateOn nextDateKind status notes",
      ]
    `);
    expect(links(html[0])).toMatchInlineSnapshot(`
      [
        "/app/x/regulatory",
        "/app/x/regulatory/licences/00000000-0000-4000-8000-000000000020",
        "/app/x/regulatory/licences/00000000-0000-4000-8000-000000000022",
      ]
    `);
    has(html[0], "PL-1", "PL-2", "Expired 01/12/2026", m.licences.nothingDue, "J Smith", "Active");
    has(html[0], m.notLegalAdvice);
  });

  it("offers no add form to somebody who may only read", async () => {
    page.perms = ["regulatory.view"];
    expect(named(await show(import("./licences/page"), { new: "1" }))).toEqual([]);
  });

  it("keeps the facts, conditions, law, copy and change form of one licence", async () => {
    const html = await show(import("./licences/[id]/page"), {}, { id: ID(20) });
    expect(named(html).sort()).toMatchInlineSnapshot(`
      [
        "file",
        "orgSlug=x conditionId=00000000-0000-4000-8000-000000000021 kind=sop refId=00000000-0000-4000-8000-000000000016 on=0",
        "orgSlug=x conditionId=00000000-0000-4000-8000-000000000021 on=1 choice",
        "orgSlug=x id=00000000-0000-4000-8000-000000000020 itemIds=00000000-0000-4000-8000-000000000010 type locationId reference issuingAuthority holderMembershipId holderName grantedOn expiresOn nextDateOn nextDateKind status notes",
        "orgSlug=x id=00000000-0000-4000-8000-000000000021",
        "orgSlug=x licenceId=00000000-0000-4000-8000-000000000020 number text",
      ]
    `);
    expect(links(html)).toMatchInlineSnapshot(`
      [
        "/app/x/regulatory/item/00000000-0000-4000-8000-000000000010",
        "/app/x/regulatory/licences",
      ]
    `);
    has(html, "The council", "02/01/2020", "Expired 01/12/2026", "Framed by the door");
    has(html, "Annex 2.1", "CCTV runs all day", "Bar rules", m.licences.copyHint, m.notLegalAdvice);
    has(html, m.licences.openCopy, m.licences.replaceCopy);
  });
});

describe("Martyn's Law", () => {
  it("keeps every notice, form and link", async () => {
    const site = {
      location_id: ID(1),
      location_name: "Oakmere House",
      expected_capacity: 250,
      capacity_note: null,
      drill_every_months: 6,
      pack_created_at: null,
      procedure: null,
      last_notice_on: null,
      last_notice_reason: null,
    };
    page.tables.mlaw_readiness = [site];
    const before = await show(import("./martyns-law/page"));
    page.tables.mlaw_readiness = [
      {
        ...site,
        pack_created_at: "2026-01-02T10:00:00Z",
        procedure: 1,
        sop_id: ID(30),
        sop_published: true,
        aware: 3,
        staff: 8,
        last_drill_on: "2026-01-10",
      },
    ];
    const after = await show(import("./martyns-law/page"));
    expect(across([before, after], named)).toMatchInlineSnapshot(`
      [
        "orgSlug=x locationId=00000000-0000-4000-8000-000000000001",
        "orgSlug=x locationId=00000000-0000-4000-8000-000000000001 capacity drillMonths note",
        "orgSlug=x locationId=00000000-0000-4000-8000-000000000001 notifiedOn reason note",
      ]
    `);
    expect(links(after)).toMatchInlineSnapshot(`
      [
        "/app/x/checklists",
        "/app/x/sops/00000000-0000-4000-8000-000000000030",
      ]
    `);
    const law = m.martynsLaw;
    has(before, law.notInForce, law.guide, law.footer, law.tier.standard, law.pack.explain);
    has(before, law.pack.description, law.sia.description, law.sia.none, law.site.capacityHint);
    has(after, "3 of 8 staff have confirmed they read it", "last drill 10/01/2026", "Published");
    has(after, "Drill overdue since 10/07/2026");
  });
});
