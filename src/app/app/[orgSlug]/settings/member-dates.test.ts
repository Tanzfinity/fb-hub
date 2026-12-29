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
const state = vi.hoisted(() => ({ allowed: true, calls: [] as unknown[] }));
vi.mock("@/core/tenancy", async () => {
  const { ForbiddenError } = await import("@/core/permissions");
  return {
    getAssignableRoles: async () => [],
    getWorkspace: async () => ({
      organisation: { id: "o", slug: "acme" },
      membershipId: "00000000-0000-4000-8000-000000000009",
    }),
    requirePermission: (_: unknown, p: string) => {
      if (!state.allowed) throw new ForbiddenError(p as never);
    },
  };
});
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (name: string, args: unknown) => {
      state.calls.push([name, args]);
      return { data: "leaving", error: null };
    },
  }),
}));

const { setMemberDates } = await import("./actions");
const m = messages.settings.people;
const PERSON = "00000000-0000-4000-8000-000000000001";
const save = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ orgSlug: "acme", membershipId: PERSON, ...fields }))
    fd.set(k, v);
  return setMemberDates({}, fd);
};

describe("setMemberDates", () => {
  beforeEach(() => {
    state.allowed = true;
    state.calls = [];
  });

  it("sends the dates with the reason", async () => {
    const r = await save({ startsOn: "2026-01-05", endsOn: "2027-01-31", reason: "new_job" });
    expect(r).toMatchObject({ status: "success", message: m.datesLeaving });
    expect(state.calls).toEqual([
      [
        "set_member_dates",
        {
          p_membership: PERSON,
          p_starts_on: "2026-01-05",
          p_ends_on: "2027-01-31",
          p_end_now: false,
          p_reason: "new_job",
        },
      ],
    ]);
  });

  it.each<Record<string, string>>([{ endsOn: "2027-01-31" }, { endNow: "yes" }])(
    "an end date needs a reason, or 'Prefer not to record'",
    async (fields) => {
      expect(await save(fields)).toMatchObject({ status: "error", message: m.reasonNeeded });
      expect(state.calls).toEqual([]);
      expect(await save({ ...fields, reason: "not_recorded" })).toMatchObject({
        status: "success",
      });
    },
  );

  it("a start date alone needs no reason", async () => {
    expect(await save({ startsOn: "2026-01-05" })).toMatchObject({ status: "success" });
  });

  it("sends nothing with a reason that is not on the list, for yourself or without the permission", async () => {
    expect((await save({ endsOn: "2027-01-31", reason: "illness" })).status).toBe("error");
    expect((await save({ membershipId: "00000000-0000-4000-8000-000000000009" })).message).toBe(
      m.notYourself,
    );
    state.allowed = false;
    expect((await save({ endsOn: "2027-01-31", reason: "new_job" })).status).toBe("error");
    expect(state.calls).toEqual([]);
  });
});
