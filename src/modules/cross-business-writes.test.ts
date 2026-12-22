import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";

/**
 * Someone who belongs to two businesses works in business A ("org-a") and sends the id of
 * a record in business B ("org-b"). RLS lets them read and change it, because they have
 * rights in B, so the actions themselves must keep to the business the page belongs to.
 *
 * The Supabase client is a small in-memory stand-in that applies the filters it is given and,
 * like the composite (id, organisation_id) foreign keys, refuses a row that names a parent
 * from the other business.
 */
type Row = Record<string, unknown>;
const state = vi.hoisted(() => ({ db: {} as Record<string, Record<string, unknown>[]> }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ publicEnv: { siteUrl: "https://example.test" } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("redirect"), { digest: `NEXT_REDIRECT;${url}` });
  },
  notFound: () => {
    throw Object.assign(new Error("not found"), { digest: "NEXT_NOT_FOUND" });
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/core/tenancy", () => ({
  getWorkspace: async () => ({
    organisation: { id: "org-a", slug: "acme" },
    user: { id: "user-1" },
    membershipId: "me",
    permissions: new Set(["locations.access_all"]),
    enabledModules: new Set([
      "handovers",
      "tasks",
      "staff",
      "rota",
      "time_attendance",
      "sop_library",
    ]),
  }),
  can: () => true,
  requirePermission: () => {},
}));

const PARENTS = ["membership_id", "document_id", "location_id", "step_id", "skill_id"];
const orgOf = (id: unknown) =>
  Object.values(state.db)
    .flat()
    .find((r) => r.id === id)?.organisation_id;

function query(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let run: () => { data: Row[] | null; error: { code: string } | null } = () => ({
    data: matching(),
    error: null,
  });
  const matching = () => (state.db[table] ?? []).filter((r) => filters.every((f) => f(r)));
  const one = () => {
    const { data, error } = run();
    return Promise.resolve({ data: data?.[0] ?? null, error });
  };
  const q = {
    select: () => q,
    order: () => q,
    eq: (col: string, v: unknown) => (filters.push((r) => r[col] === v), q),
    is: (col: string, v: unknown) => (filters.push((r) => (r[col] ?? null) === v), q),
    insert: (row: Row) => {
      run = () => {
        const org = row.organisation_id;
        const foreign = PARENTS.some((p) => row[p] && (orgOf(row[p]) ?? org) !== org);
        if (foreign) return { data: null, error: { code: "23503" } };
        const saved = { id: `new-${table}`, ...row };
        (state.db[table] ??= []).push(saved);
        return { data: [saved], error: null };
      };
      return q;
    },
    update: (values: Row) => {
      run = () => ({ data: matching().map((r) => Object.assign(r, values)), error: null });
      return q;
    },
    delete: () => {
      run = () => {
        const gone = matching();
        state.db[table] = (state.db[table] ?? []).filter((r) => !gone.includes(r));
        return { data: gone, error: null };
      };
      return q;
    },
    single: one,
    maybeSingle: one,
    then: (resolve: (v: unknown) => unknown) => Promise.resolve(run()).then(resolve),
  };
  return q;
}
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from: query }) }));

const handovers = await import("./handovers/actions");
const staff = await import("./staff/actions");
const rota = await import("./rota/actions");
const time = await import("./time/actions");
const sops = await import("./sops/actions");

const id = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const [ITEM, HANDOVER, MEMBER, STEP, SKILL, LOCATION, DOC] = [1, 2, 3, 4, 5, 6, 7].map(id);

function form(values: Record<string, string>) {
  const fd = new FormData();
  fd.set("orgSlug", "acme");
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

/** One record of each kind, all in the given business. */
function records(org: string): Record<string, Row[]> {
  const o = { organisation_id: org };
  return {
    memberships: [{ id: MEMBER, ...o }],
    locations: [{ id: LOCATION, ...o }],
    handovers: [{ id: HANDOVER, ...o, location_id: LOCATION }],
    handover_items: [
      {
        id: ITEM,
        ...o,
        handover_id: HANDOVER,
        body: "Till 2 short by £40",
        severity: "urgent",
        kind: "issue",
        converted_task_id: null,
      },
    ],
    tasks: [],
    onboarding_steps: [{ id: STEP, ...o }],
    onboarding_progress: [{ id: "p", ...o, membership_id: MEMBER, step_id: STEP }],
    skills: [{ id: SKILL, ...o }],
    staff_skills: [{ id: "k", ...o, membership_id: MEMBER, skill_id: SKILL, level: "learning" }],
    rota_people: [{ ...o, membership_id: MEMBER, wtr_opt_out: false, contracted_hours: 40 }],
    clock_settings: [{ ...o, location_id: LOCATION, method: "kiosk", radius_m: 100 }],
    sop_documents: [{ id: DOC, ...o }],
    sop_versions: [{ id: "v", ...o, document_id: DOC, version_no: 1, status: "draft" }],
  };
}

const actions: Record<string, () => Promise<unknown>> = {
  "turning a handover item into a task": () =>
    handovers.convertItemToTask({}, form({ itemId: ITEM })),
  "undoing an onboarding step": () =>
    staff.toggleOnboardingStep({}, form({ membershipId: MEMBER, stepId: STEP, done: "true" })),
  "removing a skill level": () =>
    staff.setStaffSkill({}, form({ membershipId: MEMBER, skillId: SKILL, level: "none" })),
  "changing a skill level": () =>
    staff.setStaffSkill({}, form({ membershipId: MEMBER, skillId: SKILL, level: "competent" })),
  "saving someone's rota details": () =>
    rota.saveRotaPerson({}, form({ membershipId: MEMBER, contractedHours: "10" })),
  "saving a property's clock-in settings": () =>
    time.saveClockSettings({}, form({ locationId: LOCATION, method: "qr", radius: "200" })),
};

describe("a record of another business the person also belongs to", () => {
  beforeEach(() => {
    state.db = records("org-b");
  });

  it.each(Object.keys(actions))("is left alone when %s", async (name) => {
    await actions[name]();
    expect(state.db).toEqual(records("org-b"));
  });

  it("is refused before any task is tried when converting a handover item", async () => {
    // The database would refuse the task too (its property belongs to the other business),
    // but only as an unexplained failure, and only while the handover itself can be read.
    const convert = actions["turning a handover item into a task"];
    expect(await convert()).toMatchObject({ status: "error", message: messages.actions.invalid });
    state.db.handovers = [];
    expect(await convert()).toMatchObject({ status: "error", message: messages.actions.invalid });
    expect(state.db.tasks).toEqual([]);
  });

  it("is not opened when starting a new SOP version", async () => {
    // A redirect would mean the other business's document was accepted.
    const result = await sops.startNewSopVersion({}, form({ documentId: DOC }));
    expect(result).toMatchObject({ status: "error", message: messages.actions.invalid });
  });
});

describe("the same actions on this business's own record", () => {
  beforeEach(() => {
    state.db = records("org-a");
  });

  it.each(Object.keys(actions))("still work when %s", async (name) => {
    expect(await actions[name]()).toMatchObject({ status: "success" });
    expect(state.db).not.toEqual(records("org-a"));
  });

  it("links the new task to the handover item", async () => {
    await handovers.convertItemToTask({}, form({ itemId: ITEM }));
    expect(state.db.tasks).toMatchObject([
      { organisation_id: "org-a", title: "Till 2 short by £40", location_id: LOCATION },
    ]);
    expect(state.db.handover_items[0].converted_task_id).toBe("new-tasks");
  });
});
