import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import type { Workspace } from "@/core/tenancy";

vi.mock("server-only", () => ({}));
vi.mock("next-intl", async (orig) => ({
  ...(await orig<object>()),
  useTranslations: (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as "app" }),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as "app" }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const q = { select: () => q, eq: async () => ({ data: [{ id: "lt", name: "Holiday" }] }) };
    return { from: () => q };
  },
}));
vi.mock("@/core/properties", () => ({
  getCurrentProperty: async () => ({ current: { id: "A", name: "House" } }),
}));
const person = (membershipId: string, name: string, at: string) => ({
  membershipId,
  name,
  locationIds: [at],
});
vi.mock("@/core/people", () => ({
  listTeam: async () => [
    person("m1", "Ana Here", "A"),
    person("m2", "Ben Elsewhere", "B"),
    person("m3", "Cat Away", "A"),
  ],
}));
const reads = vi.hoisted(() => ({
  dayShifts: vi.fn(),
  dayEntries: vi.fn(),
  openBreaks: vi.fn(),
  leaveOn: vi.fn(),
}));
vi.mock("../day-reads", () => reads);
const { WorkingToday } = await import("./working-today");

const ws = {
  organisation: { id: "org", slug: "x" },
  enabledModules: new Set(["rota", "time_attendance"]),
  permissions: new Set(["rota.view", "time.manage"]),
} as unknown as Workspace;
const now = Date.now();
const iso = (h: number) => new Date(now + h * 3600_000).toISOString();
const shift = (id: string, location_id: string, membership_id: string) => ({
  id,
  location_id,
  membership_id,
  starts_at: iso(-2),
  ends_at: iso(2),
  break_minutes: 0,
  role_label: "Waiter",
});

beforeEach(() => {
  vi.clearAllMocks();
  reads.dayShifts.mockResolvedValue({ data: [shift("s1", "A", "m1"), shift("s2", "B", "m2")] });
  reads.dayEntries.mockResolvedValue({ data: [] });
  reads.openBreaks.mockResolvedValue({ data: [] });
  reads.leaveOn.mockResolvedValue({ data: [{ membership_id: "m3", leave_type_id: "lt" }] });
});

describe("WorkingToday shares the page's reads (22/12/2026)", () => {
  it("asks for the properties the page reads, but shows only the current one", async () => {
    const html = renderToStaticMarkup(await WorkingToday({ ws, within: ["A", "B"] }));
    expect(reads.dayShifts).toHaveBeenCalledWith("org", ["A", "B"], expect.any(String));
    expect(reads.dayEntries).toHaveBeenCalledWith("org", ["A", "B"], expect.any(String));
    expect(html).toContain("Ana Here");
    expect(html).toContain("Cat Away");
    expect(html).toContain("Holiday");
    expect(html).not.toContain("Ben Elsewhere");
  });

  it("reads its own property when the page's reads do not cover it", async () => {
    await WorkingToday({ ws, within: ["B"] });
    expect(reads.dayShifts).toHaveBeenCalledWith("org", ["A"], expect.any(String));
    await WorkingToday({ ws });
    expect(reads.dayShifts).toHaveBeenLastCalledWith("org", ["A"], expect.any(String));
  });

  it("does not use another property's clocking for the same person", async () => {
    reads.dayEntries.mockResolvedValue({
      data: [
        {
          id: "e1",
          location_id: "B",
          shift_id: null,
          membership_id: "m1",
          clock_in_at: iso(-2),
          clock_out_at: null,
        },
      ],
    });
    const html = renderToStaticMarkup(await WorkingToday({ ws, within: ["A", "B"] }));
    expect(html).not.toContain("Clocked in");
  });

  it("reads no clocking without permission to manage time", async () => {
    await WorkingToday({
      ws: { ...ws, permissions: new Set(["rota.view"]) } as unknown as Workspace,
      within: ["A"],
    });
    expect(reads.dayEntries).not.toHaveBeenCalled();
    expect(reads.openBreaks).not.toHaveBeenCalled();
  });

  it("shows a visitor who is away without the reason, and says when days away failed to load", async () => {
    const planner = { ...ws, permissions: new Set(["rota.view", "rota.manage"]) } as never;
    reads.leaveOn.mockResolvedValue({
      data: [{ membership_id: "m3", leave_type_id: null, visitor: true }],
    });
    const html = renderToStaticMarkup(await WorkingToday({ ws: planner }));
    expect(reads.leaveOn).toHaveBeenCalledWith("org", expect.any(String), true);
    expect(html).toContain("Cat Away");
    expect(html).toContain(messages.rota.visitorAway);
    expect(html).not.toContain("Holiday");
    reads.leaveOn.mockResolvedValue({ data: [], error: { code: "57014" } });
    expect(renderToStaticMarkup(await WorkingToday({ ws: planner }))).toContain(
      "Who is away today couldn",
    );
  });
});
