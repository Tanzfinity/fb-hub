import { createTranslator } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "@/core/tenancy";
import messages from "@/messages/en-GB.json";
import { LabourCost } from "./labour-cost";

const db = vi.hoisted(() => ({
  sales: { data: [] as unknown, error: null as unknown },
  labour: { data: [] as unknown, error: null as unknown },
  calls: [] as string[],
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: (name: string) => {
      db.calls.push(name);
      const answer = Promise.resolve(name === "sales_daily" ? db.sales : db.labour);
      return Object.assign(answer, { eq: () => answer });
    },
  }),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));

const person = (keys: string[], whole: string[]) =>
  ({
    organisation: { id: "o", slug: "x" },
    user: { aal: "aal2" },
    enabledModules: new Set(["hr_pay", "rota"]),
    permissions: new Set(["pay.manage", ...keys]),
    assignedLocationIds: new Set(["l1"]),
    departmentKinds: new Set(["foh"]),
    wholePropertyLocationIds: new Set(whole),
  }) as unknown as Workspace;
const show = async (ws: Workspace) =>
  renderToStaticMarkup(
    await LabourCost({
      ws,
      locationId: "l1",
      days: ["2026-12-21"],
      dayLabels: ["Mon 21"],
      returnTo: "/",
    }),
  );
const say = messages.departmentLimits;

describe("takings beside the labour cost", () => {
  beforeEach(() => {
    db.calls = [];
    db.sales = { data: [], error: null };
    db.labour = { data: [], error: null };
  });

  it("says why a department's manager has none, without asking for them", async () => {
    expect(await show(person(["takings.manage"], []))).toContain(say.takings);
    expect(db.calls).toEqual(["labour_cost"]);
  });

  it("tells a failure from no takings", async () => {
    const ws = person(["takings.manage"], ["l1"]);
    expect(await show(ws)).toContain(say.noTakings);
    db.sales = { data: null, error: { message: "timeout" } };
    expect(await show(ws)).toContain(say.takingsFailed);
  });

  it("says nothing about takings to people who do not manage them", async () => {
    const html = await show(person([], ["l1"]));
    for (const text of [say.takings, say.noTakings, say.takingsFailed])
      expect(html).not.toContain(text);
  });

  it("never shows a failed labour cost as £0", async () => {
    db.labour = { data: null, error: { message: "timeout" } };
    const html = await show(person([], ["l1"]));
    expect(html).toContain(say.loadFailed);
    expect(html).not.toContain("£0");
  });
});
