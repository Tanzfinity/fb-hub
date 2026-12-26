import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";

vi.mock("@/lib/env", () => ({ publicEnv: { siteUrl: "https://example.test" } }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/core/tenancy", () => ({
  getAssignableRoles: async () => [],
  getWorkspace: async () => ({ organisation: { id: "o", slug: "acme" } }),
  requirePermission: () => {},
}));
const db = vi.hoisted(() => ({
  calls: [] as unknown[],
  error: null as { code: string; message: string } | null,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (name: string, args: unknown) => {
      db.calls.push([name, args]);
      return { data: null, error: db.error };
    },
  }),
}));

const { addFromOtherProperty } = await import("./actions");
const m = messages.settings.people.otherProperty;
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const form = (fields: [string, string][]) => {
  const fd = new FormData();
  fd.set("orgSlug", "acme");
  for (const [k, v] of fields) fd.append(k, v);
  return fd;
};
const who: [string, string][] = [
  ["membershipId", id(1)],
  ["locationId", id(2)],
];

describe("addFromOtherProperty", () => {
  beforeEach(() => {
    db.calls = [];
    db.error = null;
  });

  it("adds the person to the whole property", async () => {
    const r = await addFromOtherProperty(
      {},
      form([...who, ["whole", "1"], ["departmentIds", id(3)]]),
    );
    expect(r).toMatchObject({ status: "success", message: m.added });
    expect(db.calls).toEqual([
      [
        "set_member_departments",
        { p_membership: id(1), p_location: id(2), p_departments: [], p_primary: null },
      ],
    ]);
  });

  it("adds the person to departments, with the main one", async () => {
    await addFromOtherProperty(
      {},
      form([
        ...who,
        ["departmentIds", id(3)],
        ["departmentIds", id(4)],
        ["primaryDepartmentId", id(4)],
      ]),
    );
    expect(db.calls).toEqual([
      [
        "set_member_departments",
        { p_membership: id(1), p_location: id(2), p_departments: [id(3), id(4)], p_primary: id(4) },
      ],
    ]);
  });

  it.each([
    ["nobody chosen", [["locationId", id(2)]] as [string, string][], m.choosePerson],
    ["nowhere chosen", who, m.choosePlace],
  ])("sends nothing with %s", async (_, fields, message) => {
    expect(await addFromOtherProperty({}, form(fields))).toMatchObject({
      status: "error",
      message,
    });
    expect(db.calls).toEqual([]);
  });

  it("explains a refusal by the database", async () => {
    db.error = { code: "42501", message: "no" };
    expect(await addFromOtherProperty({}, form([...who, ["whole", "1"]]))).toMatchObject({
      status: "error",
      message: m.refused,
    });
  });
});
