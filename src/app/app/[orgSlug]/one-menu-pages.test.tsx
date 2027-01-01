/**
 * The settings and record pages after the "pages of one menu" clean-up: every form that moved to
 * a tab, an address or an opened row is still there and still sends the same fields.
 */
import { createTranslator } from "next-intl";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { drawn } from "@/test/drawn";
const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const h = vi.hoisted(() => ({
  db: {} as Record<string, unknown[]>,
  perms: null as string[] | null,
}));
vi.mock("server-only", () => ({}));
vi.mock("next-intl", async (orig) => ({
  ...(await orig<object>()),
  useTranslations: (n: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: n as "app" }),
  useFormatter: () => ({ dateTime: String, number: String, relativeTime: String }),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (n: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: n as "app" }),
  getFormatter: async () => ({ dateTime: String, number: String, relativeTime: String }),
}));
vi.mock("next/navigation", async (orig) => ({
  ...(await orig<object>()),
  useRouter: () => ({ refresh() {}, push() {}, prefetch() {} }),
  usePathname: () => "/app/x/settings",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/supabase/server", () => {
  const q = (name: string) => {
    let rows = [...((h.db[name] ?? []) as Record<string, unknown>[])];
    let single = false;
    const p: unknown = new Proxy(
      {},
      {
        get: (_t, m) => {
          if (m === "then")
            return (ok: (r: unknown) => unknown, no: (e: unknown) => unknown) =>
              Promise.resolve({
                data: single ? (rows[0] ?? null) : rows,
                count: rows.length,
                error: null,
              }).then(ok, no);
          return (a: string, b: unknown) => {
            if (m === "maybeSingle" || m === "single") single = true;
            if (rows.length && typeof a === "string" && a in rows[0]) {
              if (m === "eq") rows = rows.filter((r) => r[a] === b);
              if (m === "is") rows = rows.filter((r) => (r[a] ?? null) === b);
              if (m === "in") rows = rows.filter((r) => (b as unknown[]).includes(r[a]));
            }
            return p;
          };
        },
      },
    );
    return p;
  };
  return {
    createClient: async () => ({
      from: q,
      rpc: q,
      storage: {
        from: () => ({
          createSignedUrl: async () => ({
            data: { signedUrl: "https://s/photo.jpg" },
            error: null,
          }),
          createSignedUrls: async (ps: string[]) => ({
            data: ps.map((path) => ({ path, signedUrl: "https://s/" + path })),
            error: null,
          }),
        }),
      },
    }),
  };
});
const props = [
  { id: U(1), name: "Oak House" },
  { id: U(2), name: "Elm Bistro" },
];
vi.mock("@/core/properties", () => ({
  getCurrentProperty: async () => ({ current: props[0], properties: props }),
  listMyProperties: async () => props,
  getPropertyScope: async () => ({
    mode: "one",
    current: props[0],
    properties: props,
    locationIds: [U(1)],
  }),
}));
vi.mock("@/core/tenancy", async (orig) => {
  const { MODULE_KEYS } = await import("@/core/modules");
  const { PERMISSIONS } = await import("@/core/permissions");
  return {
    ...(await orig<object>()),
    getWorkspace: async () => ({
      user: { id: U(100), email: "a@b.c", fullName: "Priya", aal: "aal2" },
      organisation: {
        id: "org",
        slug: "x",
        name: "Oak",
        created_at: "2026-01-01T00:00:00Z",
        business_types: ["hotel"],
        dashboard_widgets: ["action_centre", "getting_started"],
      },
      membershipId: U(200),
      role: { id: U(300), key: "owner", name: "Owner" },
      plan: { name: "Core", validTo: null },
      permissions: new Set(h.perms ?? PERMISSIONS),
      enabledModules: new Set(MODULE_KEYS),
      orgModules: new Set(MODULE_KEYS),
      grantedModules: new Set(MODULE_KEYS),
      departmentIds: new Set(),
      departmentKinds: new Set(),
      assignedLocationIds: new Set([U(1)]),
      wholePropertyLocationIds: new Set(),
      managedDepartmentIds: new Set(),
      jobPositions: [],
      locations: props,
      organisations: [],
      unreadCount: 0,
      acceptedAupVersions: null,
    }),
  };
});
const O = { organisation_id: "org" };
const T = "2026-12-01T10:00:00Z";
const db = (): Record<string, unknown[]> => ({
  locations: [
    {
      ...O,
      ...props[0],
      archived_at: null,
      nation: "england",
      town: "York",
      postcode: "YO1",
      address_line1: "1 High St",
      address_line2: null,
      phone: "01",
    },
    { ...O, ...props[1], archived_at: null, nation: "england" },
    { ...O, id: U(3), name: "Shut Inn", archived_at: T, nation: "england" },
  ],
  departments: [
    {
      ...O,
      id: U(10),
      name: "Kitchen",
      kind: "kitchen",
      colour: null,
      location_id: U(1),
      archived_at: null,
    },
    {
      ...O,
      id: U(11),
      name: "Bar",
      kind: "bar",
      colour: null,
      location_id: U(2),
      archived_at: null,
    },
  ],
  outlets: [{ ...O, id: U(20), name: "Terrace", location_id: U(1), archived_at: null }],
  memberships: [
    {
      ...O,
      id: U(200),
      user_id: U(100),
      role_id: U(300),
      status: "active",
      deleted_at: null,
      joined_at: T,
      starts_on: null,
      ends_on: null,
    },
    {
      ...O,
      id: U(201),
      user_id: U(101),
      role_id: U(301),
      status: state.status,
      deleted_at: null,
      joined_at: T,
      starts_on: "2026-01-01",
      ends_on: state.ends,
    },
  ],
  profiles: [
    { id: U(100), full_name: "Priya", preferred_name: null },
    { id: U(101), full_name: "Sam Lee", preferred_name: null },
  ],
  roles: [
    {
      ...O,
      id: U(300),
      key: "owner",
      name: "Owner",
      is_system: true,
      archived_at: null,
      description: "",
    },
    {
      ...O,
      id: U(301),
      key: "c1",
      name: "Waiter",
      is_system: false,
      archived_at: null,
      description: "d",
    },
    {
      ...O,
      id: U(302),
      key: "c2",
      name: "Old role",
      is_system: false,
      archived_at: T,
      description: "",
    },
  ],
  role_permissions: [{ ...O, role_id: U(301), permission_key: "tasks.view" }],
  permissions: [
    { key: "people.view", description: "See people" },
    { key: "tasks.manage", description: "Manage tasks" },
    { key: "allergens.approve", description: "Approve" },
  ],
  employee_assignments: [
    {
      ...O,
      id: U(400),
      membership_id: U(201),
      location_id: U(1),
      department_id: U(10),
      job_position_id: U(500),
      is_main_department: true,
    },
  ],
  job_positions: [
    { ...O, id: U(500), name: "Waiter", department_kind: null, archived_at: null },
    { ...O, id: U(501), name: "Old", department_kind: null, archived_at: T },
  ],
  invitations: [
    {
      ...O,
      id: U(600),
      email: "n@x.y",
      role_id: U(301),
      location_id: U(1),
      created_at: T,
      expires_at: "2027-01-01T00:00:00Z",
      accepted_at: null,
      revoked_at: null,
    },
  ],
  deleted_members: [
    {
      ...O,
      id: U(700),
      full_name: "Gone",
      email: "g@x.y",
      role_name: "Waiter",
      properties: ["Oak"],
      joined_at: T,
      deleted_at: T,
      deleted_by_name: "Priya",
      reason: "left",
      retain_until: "2027-01-01",
      restored_at: null,
    },
  ],
  modules: [
    {
      key: "tasks",
      name: "Tasks",
      description: "d",
      category: "operations",
      status: "available",
      depends_on: [],
      sort_order: 1,
      department_scoped: true,
    },
    {
      key: "rota",
      name: "Rota",
      description: "d",
      category: "people",
      status: "available",
      depends_on: [],
      sort_order: 2,
      department_scoped: true,
    },
  ],
  business_templates: [],
  department_modules: [{ ...O, department_id: U(10), module_key: "tasks" }],
  pms_connections: [
    {
      id: U(800),
      location_id: U(1),
      mode: "live",
      site_id: "s",
      interface_id: "i",
      operator_code: "o",
      endpoint_key: "uk",
      rooms_to_sell: 10,
      enabled: true,
      last_synced_at: T,
      last_status: "ok",
      last_error_code: null,
      organisation_id: "org",
    },
  ],
  tasks: [
    {
      ...O,
      id: U(1000),
      title: "Clean",
      description: "All of it",
      status: "open",
      priority: "high",
      due_at: "2026-12-02T10:00:00Z",
      recurrence: "none",
      assignee_id: U(101),
      assigned_role_id: null,
      location_id: U(1),
      created_by: U(100),
      created_at: T,
      completed_at: null,
    },
  ],
  task_comments: [
    { id: U(1001), task_id: U(1000), author_id: U(101), body: "Hello", created_at: T },
  ],
  incident_reports: [
    {
      ...O,
      id: U(1100),
      title: "Leak",
      kind: state.kind,
      food_category: null,
      severity: "high",
      status: "open",
      description: "Wet",
      photo_path: "p.jpg",
      location_id: U(1),
      department_id: U(10),
      reported_by: U(101),
      reported_at: T,
      assigned_to: U(101),
      resolved_at: null,
      resolution_notes: "Dried",
    },
  ],
  mt_jobs: [
    {
      ...O,
      id: U(1200),
      title: "Oven",
      kind: "fault",
      priority: "urgent",
      status: "assigned",
      details: "Cold",
      photo_path: "p.jpg",
      location_id: U(1),
      asset_id: U(1300),
      reported_by: U(101),
      reported_at: T,
      assigned_to: U(101),
      contractor: "Acme",
      due_on: "2026-12-02",
      fixed_at: null,
      resolution: null,
      source_type: "incident",
      source_id: U(1100),
    },
  ],
  mt_job_costs: [{ ...O, job_id: U(1200), note_id: null, cost_pence: 8500 }],
  mt_job_notes: [
    {
      job_id: U(1200),
      id: U(1201),
      kind: "note",
      meta: {},
      body: "Booked",
      author_id: U(101),
      created_at: T,
    },
  ],
  mt_assets: [
    {
      ...O,
      id: U(1300),
      name: "Oven",
      category: "kitchen",
      location_id: U(1),
      location_detail: "Back",
      make: "Rational",
      model: "X",
      serial_number: "9",
      purchased_on: "2025-01-01",
      warranty_until: null,
      last_serviced_on: null,
      next_service_on: "2026-12-01",
      contractor_name: "Acme",
      contractor_phone: "02",
      contractor_email: null,
      notes: "Note",
      archived_at: null,
      fs_equipment_id: null,
    },
  ],
  handovers: [
    {
      ...O,
      id: U(1400),
      shift_label: "Evening",
      notes: "Busy",
      location_id: U(1),
      department_id: U(10),
      author_id: U(101),
      submitted_at: T,
      acknowledged_at: null,
    },
  ],
  handover_items: [
    {
      id: U(1401),
      handover_id: U(1400),
      body: "Fridge loud",
      kind: "maintenance",
      severity: "urgent",
      status: "open",
      created_at: T,
      converted_task_id: null,
    },
    {
      id: U(1402),
      handover_id: U(1400),
      body: "VIP",
      kind: "guest",
      severity: "normal",
      status: "resolved",
      resolved_at: T,
      resolved_by: U(101),
      created_at: T,
      converted_task_id: null,
    },
  ],
  briefings: [
    {
      ...O,
      id: U(1500),
      title: "Christmas",
      body: "Hi",
      briefing_date: "2026-12-24",
      location_id: U(1),
      department_id: null,
      published_by: U(101),
      published_at: T,
      archived_at: null,
      requires_ack: true,
    },
  ],
  briefing_acknowledgements: [{ briefing_id: U(1500), user_id: U(101), acknowledged_at: T }],
  checklist_runs: [
    {
      ...O,
      id: U(1600),
      template_id: U(1601),
      version_id: U(1602),
      location_id: U(1),
      run_date: "2026-12-01",
      status: state.run,
      completed_by: U(101),
      completed_at: T,
    },
  ],
  checklist_templates: [
    {
      ...O,
      id: U(1601),
      name: "Opening",
      description: "",
      category: "opening",
      frequency: "weekly",
      weekdays: [1],
      due_time: "10:00",
      location_id: U(1),
      department_id: U(10),
      archived_at: null,
      current_version_id: U(1602),
    },
    {
      ...O,
      id: U(1603),
      name: "Old list",
      category: "opening",
      frequency: "daily",
      location_id: U(1),
      department_id: null,
      archived_at: T,
    },
  ],
  checklist_template_versions: [{ ...O, id: U(1602), version_no: 3 }],
  checklist_items: [
    {
      id: U(1610),
      version_id: U(1602),
      kind: "check",
      label: "Lights",
      required: true,
      min_value: null,
      max_value: null,
      unit: null,
      guidance: "All",
    },
    {
      id: U(1611),
      version_id: U(1602),
      kind: "temperature",
      label: "Fridge",
      required: true,
      min_value: 0,
      max_value: 5,
      unit: "C",
      guidance: null,
    },
    {
      id: U(1612),
      version_id: U(1602),
      kind: "photo",
      label: "Photo",
      required: false,
      min_value: null,
      max_value: null,
      unit: null,
      guidance: null,
    },
    {
      id: U(1613),
      version_id: U(1602),
      kind: "text",
      label: "Notes",
      required: false,
      min_value: null,
      max_value: null,
      unit: null,
      guidance: null,
    },
  ],
  checklist_responses: [
    {
      run_id: U(1600),
      item_id: U(1611),
      value_bool: null,
      value_text: null,
      value_number: 9,
      photo_path: null,
      is_out_of_range: true,
      responded_by: U(101),
      responded_at: T,
    },
  ],
  checklist_verifications: [],
  sop_documents: [
    {
      ...O,
      id: U(1700),
      title: "Handwash",
      category_id: null,
      current_version_id: U(1701),
      archived_at: null,
    },
  ],
  sop_versions: [
    {
      id: U(1701),
      document_id: U(1700),
      version_no: 1,
      status: "published",
      body: "# Wash",
      change_summary: "New",
      requires_acknowledgement: true,
      published_at: T,
      created_at: T,
      decided_by: U(100),
      target_role_ids: [U(301)],
      target_location_ids: [],
    },
    ...(state.sop
      ? [
          {
            id: U(1702),
            document_id: U(1700),
            version_no: 2,
            status: state.sop,
            body: "# Wash 2",
            change_summary: "Two",
            decision_comment: "Fix it",
            requires_acknowledgement: true,
            submitted_by: U(101),
            submitted_at: T,
            created_at: T,
            target_role_ids: [],
            target_location_ids: [],
          },
        ]
      : []),
  ],
  sop_acknowledgements: [],
  action_items: [{ kind: "sop_acknowledgement", ref_id: U(1701) }],
  sop_acknowledgement_status: [
    { user_id: U(101), full_name: "Sam Lee", acknowledged_at: null },
    { user_id: U(100), full_name: "Priya", acknowledged_at: T },
  ],
  sop_categories: [{ ...O, id: U(1710), name: "Hygiene", archived_at: null }],
  ai_usage: [{ live_used: 3, practice_used: 5, monthly_limit: 100 }],
  ai_requests: [
    {
      ...O,
      id: U(1800),
      user_id: U(101),
      kind: "sop",
      mode: "practice",
      question: "How?",
      outcome: "answered",
      model: null,
      tasks_created: 0,
      created_at: T,
    },
  ],
  integration_overview: [
    {
      provider: "mock_pms",
      kind: "pms",
      is_mock: true,
      supports_webhooks: true,
      provider_enabled: true,
      platform_on: true,
      mocks_allowed: true,
    },
    {
      provider: "real_pms",
      kind: "pms",
      is_mock: false,
      supports_webhooks: false,
      provider_enabled: false,
      platform_on: false,
      mocks_allowed: false,
    },
  ],
  integration_connections: [
    {
      ...O,
      id: U(1900),
      location_id: U(1),
      provider: "mock_pms",
      status: "active",
      config: {},
      last_synced_at: T,
      last_error_code: null,
    },
  ],
  integration_connection_secrets: [],
});
const state = {
  status: "active",
  ends: null as string | null,
  kind: "maintenance",
  run: "completed",
  sop: null as string | null,
};
const pages = import.meta.glob("./**/page.tsx");
const attr = (tag: string, a: string) => tag.match(new RegExp(`\\s${a}="([^"]*)"`))?.[1];
function read(html: string) {
  const forms = [...html.matchAll(/<form[^>]*>([\s\S]*?)<\/form>/g)].map((m) => {
    const f = [...m[1].matchAll(/<(input|select|textarea)\b[^>]*>/g)]
      .map(([tag, el]) => {
        const n = attr(tag, "name");
        if (!n || n.startsWith("$ACTION")) return null;
        const type = attr(tag, "type") ?? el;
        return `${n}:${type}${["hidden", "radio", "checkbox"].includes(type) && n !== "clientId" ? "=" + attr(tag, "value") : ""}${/ checked=""/.test(tag) ? "*" : ""}`;
      })
      .filter(Boolean)
      .sort();
    return f.join("|");
  });
  const links = [...html.matchAll(/<a\b[^>]*href="([^"]*)"/g)].map((m) => m[1]);
  const buttons = [...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map((m) =>
    m[1].replace(/<[^>]+>/g, "").trim(),
  );
  const text = html
    .replace(/<(script|style)[\s\S]*?<\/\1>/g, "")
    .replace(/<[^>]+>/g, "\n")
    .split("\n")
    .map((x) =>
      x
        .replace(/&#x27;/g, "'")
        .replace(/&amp;/g, "&")
        .trim(),
    )
    .filter(Boolean);
  return { forms, links, buttons, text };
}

beforeAll(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.invalid");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_not_a_real_key_for_tests");
});
beforeEach(() => {
  Object.assign(state, {
    status: "active",
    ends: null,
    kind: "maintenance",
    run: "completed",
    sop: null,
  });
  h.perms = null;
});

async function open(
  path: string,
  params: Record<string, string> = {},
  search: Record<string, string> = {},
) {
  vi.resetModules();
  h.db = db();
  const { default: Page } = (await pages[`./${path}/page.tsx`]()) as {
    default: (p: unknown) => Promise<React.ReactNode>;
  };
  const html = await drawn(
    await Page({
      params: Promise.resolve({ orgSlug: "x", ...params }),
      searchParams: Promise.resolve(search),
    }),
  );
  const page = read(html);
  return { ...page, html, words: page.text.join(" ") };
}
/** The field names of the form that holds a button with these words, in order, without repeats. */
function fieldsOf(page: { html: string }, button: string) {
  const form = [...page.html.matchAll(/<form[^>]*>([\s\S]*?)<\/form>/g)].find((m) =>
    [...m[1].matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].some(
      (b) => b[1].replace(/<[^>]+>/g, "").trim() === button,
    ),
  );
  if (!form) return null;
  return [
    ...new Set(
      [...form[1].matchAll(/<(?:input|select|textarea)\b[^>]*>/g)]
        .map(([tag]) => attr(tag, "name"))
        .filter((n): n is string => !!n && !n.startsWith("$ACTION")),
    ),
  ].sort();
}

type Row = [
  page: string,
  params: Record<string, string>,
  search: Record<string, string>,
  button: string,
  fields: string,
  over?: Partial<typeof state>,
];
/** Button → the fields its form sends. The lists were read from the pages before the change. */
const FORMS: Row[] = [
  ["settings", {}, {}, "Use the recommended set", "orgSlug widgets"],
  [
    "settings/people",
    {},
    { new: "person" },
    "Create invitation link",
    "email locationId orgSlug roleId",
  ],
  ["settings/people", {}, {}, "Withdraw", "invitationId orgSlug"],
  ["settings/roles", {}, { new: "role" }, "Create role", "copyFromRoleId description name orgSlug"],
  ["settings/roles/[roleId]", { roleId: U(302) }, {}, "Move people", "orgSlug roleId toRoleId"],
  ["settings/roles/[roleId]", { roleId: U(302) }, {}, "Restore role", "archive orgSlug roleId"],
  ["settings/roles/[roleId]", { roleId: U(302) }, {}, "Delete role", "orgSlug roleId"],
  [
    "settings/roles/positions",
    {},
    { new: "position" },
    "Add position",
    "departmentKind name orgSlug",
  ],
  ["settings/roles/positions", {}, {}, "Save", "departmentKind name orgSlug positionId"],
  ["settings/roles/positions", {}, {}, "Archive", "archive orgSlug positionId"],
  ["settings/roles/positions", {}, { archived: "1" }, "Restore", "archive orgSlug positionId"],
  ["settings/roles/positions", {}, { archived: "1" }, "Delete", "orgSlug positionId"],
  ["settings/modules", {}, {}, "Switch off, Tasks", "enable moduleKey orgSlug"],
  ["settings/modules/departments", {}, {}, "Save", "departmentId modules orgSlug"],
  [
    "settings/locations",
    {},
    { new: "property" },
    "Add property",
    "addressLine1 addressLine2 name nation orgSlug phone postcode town",
  ],
  ["settings/locations", {}, {}, "Add department", "colour kind locationId name orgSlug"],
  ["settings/locations", {}, {}, "Add outlet", "locationId name orgSlug"],
  ["settings/locations", {}, { archived: "1" }, "Restore", "archive locationId orgSlug"],
  ["tasks/[taskId]", { taskId: U(1000) }, {}, "Mark as done", "orgSlug status taskId"],
  ["tasks/[taskId]", { taskId: U(1000) }, {}, "Cancel task", "orgSlug status taskId"],
  ["tasks/[taskId]", { taskId: U(1000) }, {}, "Post comment", "body orgSlug taskId"],
  [
    "issues/[issueId]",
    { issueId: U(1100) },
    {},
    "Save changes",
    "assignedTo issueId issueWas orgSlug resolutionNotes severity status",
  ],
  [
    "issues/[issueId]",
    { issueId: U(1100) },
    {},
    // A guest complaint's "Putting it right" is part of the same form, saved with one press.
    "Save changes",
    "area assignedTo cause cost issueId issueWas orgSlug outcome recovery recoveryWas resolutionNotes severity status",
    { kind: "guest" },
  ],
  [
    "issues/new",
    {},
    { kind: "food_safety" },
    "Send report",
    "departmentId description foodCategory kind locationId orgSlug photoPath severity title",
  ],
  [
    "maintenance/[jobId]",
    { jobId: U(1200) },
    {},
    "Save",
    "assignedTo contractor dueOn jobId orgSlug priority",
  ],
  ["maintenance/[jobId]", { jobId: U(1200) }, {}, "Update job", "cost jobId orgSlug status text"],
  ["maintenance/[jobId]", { jobId: U(1200) }, {}, "Add a note", "body jobId orgSlug"],
  [
    "maintenance/new",
    {},
    {},
    "Report fault",
    "assetId clientId details dueOn kind locationId orgSlug photoPath priority sourceId sourceType title",
  ],
  [
    "maintenance/equipment/[assetId]",
    { assetId: U(1300) },
    {},
    "Save equipment",
    "assetId category contractorEmail contractorName contractorPhone lastServicedOn locationDetail locationId make model name notes orgSlug purchasedOn serialNumber serviceIntervalMonths warrantyUntil",
  ],
  [
    "maintenance/equipment/[assetId]",
    { assetId: U(1300) },
    {},
    "Archive",
    "archive assetId orgSlug",
  ],
  [
    "handovers/[handoverId]",
    { handoverId: U(1400) },
    {},
    "Acknowledge shift handover",
    "handoverId orgSlug",
  ],
  ["handovers/[handoverId]", { handoverId: U(1400) }, {}, "Resolve", "itemId orgSlug status"],
  ["handovers/[handoverId]", { handoverId: U(1400) }, {}, "Make it a task", "itemId orgSlug"],
  ["handovers/new", {}, {}, "Submit shift handover", "orgSlug payload"],
  ["briefings/[briefingId]", { briefingId: U(1500) }, {}, "Archive briefing", "briefingId orgSlug"],
  [
    "briefings/new",
    {},
    {},
    "Publish briefing",
    "allowReplies body briefingDate departmentId locationId orgSlug requiresAck title",
  ],
  ["checklists/runs/[runId]", { runId: U(1600) }, {}, "Countersign", "note orgSlug runId"],
  [
    "checklists/runs/[runId]",
    { runId: U(1600) },
    {},
    "Complete checklist",
    "orgSlug runId",
    { run: "in_progress" },
  ],
  ["checklists/templates", {}, {}, "Archive", "orgSlug templateId"],
  ["checklists/templates", {}, { archived: "1" }, "Restore", "archive orgSlug templateId"],
  [
    "checklists/templates/[templateId]",
    { templateId: U(1601) },
    {},
    "Save and publish",
    "orgSlug payload",
  ],
  ["sops/[docId]", { docId: U(1700) }, {}, "I have read and understood this", "orgSlug versionId"],
  ["sops/[docId]", { docId: U(1700) }, {}, "Start a new version", "documentId orgSlug"],
  ["sops/[docId]", { docId: U(1700) }, {}, "Archive procedure", "documentId orgSlug"],
  [
    "sops/[docId]",
    { docId: U(1700) },
    {},
    "Approve and publish",
    "action orgSlug versionId",
    { sop: "in_review" },
  ],
  [
    "sops/[docId]",
    { docId: U(1700) },
    {},
    "Request changes",
    "action comment orgSlug versionId",
    { sop: "in_review" },
  ],
  [
    "sops/[docId]",
    { docId: U(1700) },
    {},
    "Submit for approval",
    "action orgSlug versionId",
    { sop: "rejected" },
  ],
  [
    "sops/new",
    {},
    {},
    "Save draft",
    "body categoryId changeSummary newCategory orgSlug requiresAcknowledgement targetLocationIds targetRoleIds title",
  ],
];

describe("every form still sends the same fields", () => {
  it.each(FORMS)("%s %j %j: %s", async (path, params, search, button, fields, over) => {
    Object.assign(state, over);
    expect(fieldsOf(await open(path, params, search), button)).toEqual(fields.split(" "));
  });
});

describe("the parts of a person's page", () => {
  const params = { membershipId: U(201) };
  const forms = async (tab: string) =>
    (await open("settings/people/[membershipId]", params, { tab })).forms.join("\n");

  it("shows every kind of change on one of its tabs", async () => {
    const all = [await forms("details"), await forms("access"), await forms("departments")];
    const together = all.join("\n");
    expect(together).toContain("roleId:select");
    expect(together).toContain(`position_${U(400)}`);
    expect(together).toContain(`assign_${U(1)}`);
    expect(together).toContain(`dept_${U(1)}`);
    expect(together).toContain(`whole_${U(1)}`);
  });
  it("opens the first tab for an unknown address", async () => {
    expect(await forms("nonsense")).toBe(await forms("details"));
  });
});

describe("the dashboard cards setting stays (Home still reads it)", () => {
  it("offers each listed card as a tick, with the saved ones ticked", async () => {
    const form = (await open("settings")).forms.find((f) => f.includes("widgets:checkbox"));
    expect(form?.split("|")).toEqual([
      "orgSlug:hidden=x",
      "widgets:checkbox=action_centre*",
      "widgets:checkbox=allergen_changes",
      "widgets:checkbox=getting_started*",
      "widgets:checkbox=handovers",
    ]);
  });
});

describe("what someone without the permission sees", () => {
  it.each([
    ["issues/[issueId]", { issueId: U(1100) }, ["issues.view", "incidents.view"], "Save changes"],
    ["maintenance/[jobId]", { jobId: U(1200) }, ["maintenance.view"], "Update job"],
    [
      "maintenance/equipment/[assetId]",
      { assetId: U(1300) },
      ["maintenance.view"],
      "Save equipment",
    ],
    ["sops/[docId]", { docId: U(1700) }, ["sops.view"], "Start a new version"],
    ["tasks/[taskId]", { taskId: U(1000) }, ["tasks.view"], "Cancel task"],
  ])("%s has no manager's form", async (path, params, perms, button) => {
    h.perms = perms;
    const page = await open(path, params as Record<string, string>);
    expect(page.words.length).toBeGreaterThan(0);
    expect(page.buttons).not.toContain(button);
  });
});

describe("words that must stay", () => {
  it("keeps late work red and says so", async () => {
    const { html, words } = await open("maintenance/[jobId]", { jobId: U(1200) });
    expect(words).toContain("Overdue");
    expect(html).toContain("--danger-text");
  });
  it("keeps the statement next to the acknowledge button", async () => {
    const { words } = await open("sops/[docId]", { docId: U(1700) });
    const say = messages.sops.ackStatement;
    expect(words).toContain(say);
    expect(words.indexOf(say)).toBeLessThan(words.indexOf(messages.sops.acknowledge));
  });
  it("shows which colleagues have not read a procedure", async () => {
    const { words } = await open("sops/[docId]", { docId: U(1700) });
    expect(words).toContain("Sam Lee");
    expect(words).toContain(messages.sops.outstanding);
  });
});
