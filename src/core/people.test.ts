import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, type FakeResult } from "@/test/fake-supabase";
import messages from "@/messages/en-GB.json";
import type { Workspace } from "./tenancy";

const state = vi.hoisted(() => ({ client: {} as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("react", async (orig) => ({ ...(await orig<object>()), cache: (f: unknown) => f }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => state.client }));
vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: keyof typeof messages.common, values?: { name: string }) =>
    String(messages.common[key]).replace("{name}", values?.name ?? ""),
}));

import { displayName, listFormerPeople, listPeopleEver, withCurrent, type Person } from "./people";
import { goneFromTeam } from "@/modules/rota/data";

const ws = { organisation: { id: "o" }, membershipId: "m1", user: { id: "u1" } } as Workspace;
const answer = (results: Record<string, FakeResult>) => {
  state.client = fakeSupabase(results);
};
const people = [{ userId: "u1", name: "Ann" }] as Person[];

beforeEach(() =>
  answer({
    memberships: {
      data: [
        { id: "m2", user_id: "u2", status: "deactivated", ends_on: "2026-12-01" },
        { id: "m3", user_id: "u3", status: "deactivated", ends_on: null },
      ],
    },
    profiles: {
      data: [
        { id: "u2", full_name: "Mina Ford", preferred_name: null },
        { id: "u3", full_name: "Ben Hill", preferred_name: null },
      ],
    },
  }),
);

describe("the name on a record", () => {
  it("is still there when the person left", async () => {
    expect((await listFormerPeople(ws)).map((p) => p.name)).toEqual(["Mina Ford", "Ben Hill"]);
    expect(displayName(await listPeopleEver(ws), "u2")).toBe("Mina Ford");
  });
  it("is Former colleague when the person was erased, never empty", async () => {
    const everyone = await listPeopleEver(ws);
    expect(displayName(everyone, null)).toBe("Former colleague");
    expect(displayName(everyone, "somebody-unknown")).toBe("Former colleague");
  });
});

describe("the people to choose from", () => {
  it("are the active ones, and whoever has the work now when they left", async () => {
    expect(await withCurrent(ws, people, "u1")).toBe(people);
    expect(await withCurrent(ws, people, null)).toBe(people);
    expect(await withCurrent(ws, people, "u2")).toEqual([
      { userId: "u2", name: "Mina Ford (left)" },
      ...people,
    ]);
  });
});

describe("a row on the rota for somebody not in the team", () => {
  it("has their name and says left or suspended", async () => {
    const rows = await goneFromTeam(state.client as never, "o", ["m2", "m3", "m2", "m9"]);
    expect(rows.map((r) => r.name)).toEqual([
      "Mina Ford (left)",
      "Ben Hill (suspended)",
      "Former colleague",
    ]);
    expect(rows.every((r) => r.gone)).toBe(true);
  });
});
