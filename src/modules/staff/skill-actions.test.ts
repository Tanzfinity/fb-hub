import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";

/** renameSkill / removeSkill with the workspace, translations and Supabase client faked. */
const state = vi.hoisted(() => ({
  permissions: new Set<string>(["staff.manage"]),
  rows: [{ id: "s1" }] as { id: string }[],
  names: [] as { id: string; name: string }[],
  insert: vi.fn(),
  update: vi.fn(),
  eq: vi.fn(),
}));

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
vi.mock("@/core/tenancy", async () => {
  const { ForbiddenError } = await import("@/core/permissions");
  return {
    getWorkspace: async () => ({
      organisation: { id: "org-1", slug: "acme" },
      membershipId: "me",
      permissions: state.permissions,
      enabledModules: new Set(["staff"]),
    }),
    can: (ws: { permissions: Set<string> }, p: string) => ws.permissions.has(p),
    requirePermission: (ws: { permissions: Set<string> }, p: string) => {
      if (!ws.permissions.has(p)) throw new ForbiddenError(p as never);
    },
  };
});

function query(table: string) {
  let reading = false;
  const q: Record<string, unknown> = {
    insert: (values: unknown) => {
      state.insert(table, values);
      return q;
    },
    update: (values: unknown) => {
      state.update(table, values);
      return q;
    },
    eq: (col: string, val: unknown) => {
      state.eq(col, val);
      return q;
    },
    is: () => q,
    select: (columns: string) => {
      reading = columns.includes("name");
      return q;
    },
    then: (resolve: (v: unknown) => unknown) =>
      resolve({ data: reading ? state.names : state.rows, error: null }),
  };
  return q;
}
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ from: (table: string) => query(table) }),
}));

const { addSkill, renameSkill, removeSkill } = await import("./actions");
const SKILL = "11111111-1111-4111-8111-111111111111";

function form(values: Record<string, string>) {
  const fd = new FormData();
  fd.set("orgSlug", "acme");
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

beforeEach(() => {
  state.permissions = new Set(["staff.manage"]);
  state.rows = [{ id: SKILL }];
  state.names = [{ id: SKILL, name: "Barista" }];
  state.insert.mockReset();
  state.update.mockReset();
  state.eq.mockReset();
});

describe("one skill, one name", () => {
  const refusal = { status: "error", message: "There is already a skill called Barista." };
  const OTHER = "22222222-2222-4222-8222-222222222222";

  it("does not add a skill that is already in the matrix, whatever the capitals", async () => {
    expect(await addSkill({}, form({ name: " barista " }))).toMatchObject(refusal);
    expect(state.insert).not.toHaveBeenCalled();
    expect(await addSkill({}, form({ name: "Mixology" }))).toMatchObject({ status: "success" });
  });

  it("does not rename a skill to another one's name, but lets its own capitals change", async () => {
    expect(await renameSkill({}, form({ skillId: OTHER, name: "BARISTA" }))).toMatchObject(refusal);
    expect(await renameSkill({}, form({ skillId: SKILL, name: "BARISTA" }))).toMatchObject({
      status: "success",
    });
  });
});

describe("renameSkill", () => {
  it("renames within the business and keeps everyone's levels (only the name changes)", async () => {
    const result = await renameSkill({}, form({ skillId: SKILL, name: "  Mixology " }));
    expect(result).toMatchObject({ status: "success", message: messages.staff.skills.renamed });
    expect(state.update).toHaveBeenCalledWith("skills", { name: "Mixology" });
    expect(state.eq).toHaveBeenCalledWith("id", SKILL);
    expect(state.eq).toHaveBeenCalledWith("organisation_id", "org-1");
  });

  it("refuses a too-short name", async () => {
    const result = await renameSkill({}, form({ skillId: SKILL, name: "x" }));
    expect(result).toMatchObject({ status: "error", message: messages.staff.errors.skillName });
    expect(state.update).not.toHaveBeenCalled();
  });

  it("refuses a bad id", async () => {
    const result = await renameSkill({}, form({ skillId: "nope", name: "Mixology" }));
    expect(result).toMatchObject({ status: "error" });
    expect(state.update).not.toHaveBeenCalled();
  });

  it("says so when nothing matched (another business's skill, or already removed)", async () => {
    state.rows = [];
    const result = await renameSkill({}, form({ skillId: SKILL, name: "Mixology" }));
    expect(result).toMatchObject({ status: "error" });
  });

  it("needs staff.manage", async () => {
    state.permissions = new Set(["staff.view"]);
    const result = await renameSkill({}, form({ skillId: SKILL, name: "Mixology" }));
    expect(result).toMatchObject({ status: "error", message: messages.actions.forbidden });
    expect(state.update).not.toHaveBeenCalled();
  });
});

describe("removeSkill", () => {
  it("hides the skill (sets archived_at) instead of deleting it", async () => {
    const result = await removeSkill({}, form({ skillId: SKILL }));
    expect(result).toMatchObject({ status: "success", message: messages.staff.skills.removed });
    const [table, values] = state.update.mock.calls[0];
    expect(table).toBe("skills");
    expect(Object.keys(values)).toEqual(["archived_at"]);
    expect(Number.isNaN(Date.parse(values.archived_at))).toBe(false);
    expect(state.eq).toHaveBeenCalledWith("organisation_id", "org-1");
  });

  it("needs staff.manage", async () => {
    state.permissions = new Set(["staff.view"]);
    const result = await removeSkill({}, form({ skillId: SKILL }));
    expect(result).toMatchObject({ status: "error", message: messages.actions.forbidden });
    expect(state.update).not.toHaveBeenCalled();
  });
});
