import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "@/core/tenancy";

const asked: string[] = [];
vi.mock("server-only", () => ({}));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("./context", () => ({ reportBase: async (_: unknown, base: object) => base }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    // Like the database: attendance is refused where the person does not run the whole property.
    const answer = (name: string, at?: string) => {
      asked.push(at ? `${name} ${at}` : name);
      const result =
        at === "spa-only" ? { data: null, error: { code: "42501" } } : { data: [], error: null };
      const query: Record<string, unknown> = {
        then: (done: (r: typeof result) => unknown) => Promise.resolve(result).then(done),
      };
      for (const step of ["order", "range", "select", "eq"]) query[step] = () => query;
      return query;
    };
    return {
      rpc: (name: string, args: { p_location?: string }) => answer(name, args.p_location),
      from: (table: string) => answer(table),
    };
  },
}));

import { buildAttendance } from "./attendance";

const ws = (permissions: string[], whole: string[]) =>
  ({
    organisation: { id: "org" },
    permissions: new Set(["time.manage", "rota.manage", ...permissions]),
    enabledModules: new Set(["time_attendance", "rota", "staff"]),
    assignedLocationIds: new Set(["spa-only", "bistro"]),
    departmentKinds: new Set(["spa"]),
    wholePropertyLocationIds: new Set(whole),
  }) as unknown as Workspace;
const build = (who: Workspace, ...ids: string[]) =>
  buildAttendance({
    ws: who,
    scope: {
      from: "2026-12-21",
      to: "2026-12-27",
      locations: ids.map((id) => ({ id, name: id })),
    },
    generatedAt: new Date(),
  } as unknown as Parameters<typeof buildAttendance>[0]);

describe("the attendance report of a department manager", () => {
  beforeEach(() => void asked.splice(0));

  it("opens with the training shifts and says whose the rest is", async () => {
    const report = await build(ws([], []), "spa-only");
    expect(report.sections.map((s) => s.heading)).toEqual(["secTraining"]);
    expect(report.findings?.[0]).toEqual({ text: "wholeProperty" });
    expect(asked).not.toContain("attendance_summary spa-only");
  });

  it("holds only the properties the person runs", async () => {
    const report = await build(ws([], ["bistro"]), "spa-only", "bistro");
    expect(asked).toContain("attendance_summary bistro");
    expect(asked).not.toContain("attendance_summary spa-only");
    expect(report.findings?.map((f) => f.text)).toContain("wholeProperty");
  });

  it("is unchanged for somebody who runs the property", async () => {
    const report = await build(ws([], ["bistro"]), "bistro");
    expect(report.sections.map((s) => s.heading)).toEqual([
      "secAttendance",
      "secOvertime",
      "secTraining",
    ]);
    expect(report.findings?.map((f) => f.text)).not.toContain("wholeProperty");
  });
});
