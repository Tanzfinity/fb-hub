import { beforeEach, describe, expect, it, vi } from "vitest";
import { ID, page, view } from "@/test/page-mocks";
import { across, forms, links, words } from "@/test/controls";
import messages from "@/messages/en-GB.json";

/**
 * Audit pages after the clean-up (design 2026-12-23, section 7): forms opened from a button or a
 * row are all still there and send the same fields, and what the page says about scores stays.
 */
const m = messages.audits;
const DAY = "2026-12-22";
const AT = `${DAY}T10:00:00Z`;
const ME = ID(90);
const OTHER = ID(92);

const run = {
  id: ID(20),
  organisation_id: ID(99),
  location_id: ID(1),
  template_id: ID(10),
  version_id: ID(11),
  status: "submitted",
  started_by: OTHER,
  started_at: AT,
  submitted_at: AT,
  score_pct: 72,
  pass_mark: 80,
  passed: false,
  critical_failed: true,
  points_scored: 8,
  points_possible: 11,
  summary: "Tidy but late",
  approved_at: null,
  cancelled_at: null,
};
const action = {
  id: ID(30),
  organisation_id: ID(99),
  location_id: ID(1),
  run_id: ID(20),
  question_id: ID(12),
  title: "Fire door blocked",
  details: "Crates in front",
  critical: true,
  assigned_to: OTHER,
  due_on: "2026-12-20",
  status: "open",
  closed_at: null,
  closed_by: null,
  closed_note: null,
  photo_path: null,
  created_at: AT,
};

type Page = { default: (props: never) => Promise<React.ReactNode> };
const show = async (load: Promise<Page>, at: Record<string, string> = {}, params = {}) =>
  view((await load).default, params, at);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(`${DAY}T12:00:00Z`), toFake: ["Date"] });
  page.perms = page.modules = null;
  page.tables = {
    au_schedule: [
      {
        template_id: ID(10),
        location_id: ID(1),
        location_name: "Oakmere House",
        template_name: "Opening walk",
        next_due_on: "2026-12-20",
        last_submitted_at: "2026-11-20T10:00:00Z",
        in_progress_run: null,
      },
      {
        template_id: ID(13),
        location_id: ID(1),
        location_name: "Oakmere House",
        template_name: "Cellar check",
        next_due_on: "2026-12-24",
        last_submitted_at: null,
        in_progress_run: ID(21),
      },
    ],
    au_runs: [run],
    au_templates: [
      {
        id: ID(10),
        name: "Opening walk",
        description: "Front of house",
        category: "brand_standards",
        frequency: "monthly",
        location_id: null,
        pass_mark: 80,
        archived_at: null,
        created_by: ME,
        current_version_id: ID(11),
      },
    ],
    au_template_versions: [
      { id: ID(11), version_no: 2, pass_mark: 80, created_by: ME, created_at: AT },
    ],
    au_questions: [
      {
        id: ID(12),
        position: 1,
        section: "Entrance",
        label: "Is the fire door clear?",
        guidance: "Look both sides",
        weight: 3,
        critical: true,
        photo_on_fail: true,
      },
    ],
    au_answers: [
      {
        question_id: ID(12),
        result: "fail",
        note: "Crates",
        photo_path: null,
        action_owner: null,
        action_due_on: null,
        answered_by: OTHER,
        answered_at: AT,
      },
    ],
    au_actions: [action],
  };
  return () => vi.useRealTimers();
});

const named = (html: string) => forms(html).filter(Boolean);

describe("audits", () => {
  const all = async () => [
    await show(import("./page")),
    await show(import("./page"), { new: "1" }),
    await show(import("./page"), { view: "awaiting" }),
  ];

  it("starts an audit from the due list or from the button, with the same fields", async () => {
    const html = await all();
    expect(across(html, named)).toMatchInlineSnapshot(`
      [
        "orgSlug=x clientId templateId locationId",
        "orgSlug=x templateId=00000000-0000-4000-8000-000000000010 locationId=00000000-0000-4000-8000-000000000001 clientId",
      ]
    `);
    expect(across(html, links)).toMatchInlineSnapshot(`
      [
        "/app/x/audits",
        "/app/x/audits/actions",
        "/app/x/audits/runs/00000000-0000-4000-8000-000000000020",
        "/app/x/audits/runs/00000000-0000-4000-8000-000000000021",
        "/app/x/audits/templates",
        "/app/x/audits?month=2026-12",
        "/app/x/audits?view=awaiting",
        "/app/x/audits?view=in_progress",
      ]
    `);
  });

  it("still says how many are to do, which is late and what a score does not mean", async () => {
    const text = words((await all())[0]);
    for (const w of [
      "Opening walk",
      "Due 20/12/2026",
      "last done 20/11/2026",
      "Critical point failed",
    ])
      expect(text).toContain(w);
    expect(text).toContain(m.disclaimer);
  });
});

describe("one audit", () => {
  const show20 = () => show(import("./runs/[runId]/page"), {}, { runId: ID(20) });

  it("is approved with the same form, and says a critical point failed", async () => {
    const html = await show20();
    expect(named(html)).toMatchInlineSnapshot(`
      [
        "orgSlug=x runId=00000000-0000-4000-8000-000000000020 note",
      ]
    `);
    const text = words(html);
    for (const w of [m.criticalFailedBody, m.disclaimer, m.approveHint, "Tidy but late", "Crates"])
      expect(text).toContain(w);
  });

  it("cannot be approved by whoever carried it out", async () => {
    page.tables.au_runs = [{ ...run, started_by: ME }];
    const html = await show20();
    expect(named(html)).toEqual([]);
    expect(words(html)).toContain(m.approveSomeoneElse);
  });

  it("is answered, finished and cancelled on one page", async () => {
    page.tables.au_runs = [{ ...run, status: "in_progress", started_by: ME, score_pct: null }];
    const html = await show20();
    expect(named(html)).toMatchInlineSnapshot(`
      [
        "orgSlug=x runId=00000000-0000-4000-8000-000000000020",
      ]
    `);
    const text = words(html);
    for (const w of [
      "Is the fire door clear?",
      "Look both sides",
      "Critical",
      "Weight 3",
      m.photoOnFail,
      m.runner.photoNeeded,
      m.runner.dueDefaultCritical,
      m.cancelHint,
      m.disclaimer,
    ])
      expect(text).toContain(w);
    for (const id of ["note", "owner", "due"]) expect(html).toContain(`id="${id}-${ID(12)}"`);
    expect(html).toContain('type="file"');
    expect(html).toContain('id="audit-summary"');
  });
});

describe("one action", () => {
  const show30 = () => show(import("./actions/[actionId]/page"), {}, { actionId: ID(30) });

  it("is marked done, given to somebody else or cancelled with the same forms", async () => {
    const html = await show30();
    expect(named(html).sort()).toMatchInlineSnapshot(`
      [
        "orgSlug=x actionId=00000000-0000-4000-8000-000000000030 assignedTo dueOn",
        "orgSlug=x actionId=00000000-0000-4000-8000-000000000030 status=cancelled note",
        "orgSlug=x actionId=00000000-0000-4000-8000-000000000030 status=done photoPath= note",
      ]
    `);
    expect(words(html)).toContain("Overdue");
  });

  it("is opened again when it is closed", async () => {
    page.tables.au_actions = [
      { ...action, status: "done", closed_by: OTHER, closed_at: AT, closed_note: "Moved them" },
    ];
    const html = await show30();
    expect(named(html)).toMatchInlineSnapshot(`
      [
        "orgSlug=x actionId=00000000-0000-4000-8000-000000000030 status=open",
      ]
    `);
    expect(words(html)).toContain("Moved them");
  });

  it("offers nothing to somebody who neither owns it nor runs the audit", async () => {
    page.perms = ["audits.view"];
    expect(named(await show30())).toEqual([]);
  });
});

describe("templates", () => {
  it("lists every template and example", async () => {
    const html = await show(import("./templates/page"));
    expect(links(html)).toMatchInlineSnapshot(`
      [
        "/app/x/audits",
        "/app/x/audits/actions",
        "/app/x/audits/templates",
        "/app/x/audits/templates/00000000-0000-4000-8000-000000000010",
        "/app/x/audits/templates/new",
        "/app/x/audits/templates/new?example=bar_cellar",
        "/app/x/audits/templates/new?example=food_hygiene",
        "/app/x/audits/templates/new?example=front_of_house",
        "/app/x/audits/templates/new?example=people",
      ]
    `);
    expect(words(html)).toContain("80%");
  });

  it("keeps every field of every question in the page while its row is closed", async () => {
    const html = await show(import("./templates/[templateId]/page"), {}, { templateId: ID(10) });
    for (const id of ["name", "description", "category", "location", "frequency", "pass"])
      expect(html).toContain(`id="tpl-${id}"`);
    for (const id of ["section", "weight", "label", "guidance"])
      expect(html).toContain(`id="q-${id}-q0"`);
    expect(html).toContain('value="Is the fire door clear?"');
    expect(named(html)).toMatchInlineSnapshot(`
      [
        "orgSlug=x templateId=00000000-0000-4000-8000-000000000010 archived=1",
      ]
    `);
    const text = words(html);
    for (const w of [
      m.templates.criticalHint,
      m.templates.photoOnFailHint,
      m.templates.archiveHint,
    ])
      expect(text).toContain(w);
  });

  it("says an example is not an official checklist", async () => {
    const html = await show(import("./templates/new/page"), { example: "bar_cellar" });
    expect(words(html)).toContain(m.templates.exampleNote);
  });
});

describe("someone who may read audits but not carry one out", () => {
  it("is not offered a start, and is told what the page is for", async () => {
    page.perms = ["audits.view"];
    const html = await show(import("./page"), {});
    expect(html).not.toContain("?new=1");
    expect(html).toContain(m.descriptionReader);
    // The address with the form still opened by hand: the list, not a form that would be refused.
    expect(await show(import("./page"), { new: "1" })).not.toContain('name="templateId"');
    page.perms = ["audits.view", "audits.conduct"];
    expect(await show(import("./page"), {})).toContain("?new=1");
  });
});
