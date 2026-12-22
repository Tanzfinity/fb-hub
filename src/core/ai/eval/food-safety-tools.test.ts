import { describe, expect, it, vi } from "vitest";
import { composeStatements, payloadOf } from "../compose";
import { planTools } from "../providers/practice";
import { copilotRegistry } from "../tools/operational";
import { permittedTools, runToolCall } from "../tools/policy";
import type { ToolScope } from "../tools/registry";
import { ORG_A, PERSONAS, fakeDb, translator } from "./harness";

vi.mock("server-only", () => ({}));

/**
 * HACCP plan status and supplier attention (plan 2026-12-10, Task 4): food safety readers get
 * plan status per property; only food safety managers get the supplier list, and it names
 * businesses only, never a contact person, email or phone number.
 */

const registry = copilotRegistry();

async function run(scope: ToolScope, tool: string) {
  const { db, calls } = fakeDb(scope);
  const rec = await runToolCall({ scope, db }, registry, tool, {}, 1, () => "S1");
  return { rec, calls };
}

const recorder: ToolScope = {
  ...PERSONAS.deptManager,
  permissions: new Set([...PERSONAS.deptManager.permissions, "food_safety.record"]),
  enabledModules: new Set([...PERSONAS.deptManager.enabledModules, "food_safety"]),
};

describe("haccp_plan_status", () => {
  it("lists each property's published plan, review date, CCPs and monitoring problems", async () => {
    const { rec } = await run(PERSONAS.owner, "haccp_plan_status");
    if (rec.result.status !== "ok") throw new Error(JSON.stringify(rec.result));
    const props = rec.result.data.properties as Record<string, unknown>[];
    expect(props).toEqual([
      {
        property: "Oakmere Bar",
        version_no: null,
        published_on: null,
        review_due: null,
        review_overdue: false,
        ccps: 0,
        monitoring_problems_7d: 0,
      },
      {
        property: "Oakmere Brasserie",
        version_no: 2,
        published_on: "01/06/2026",
        review_due: "01/12/2026",
        review_overdue: true,
        ccps: 2,
        monitoring_problems_7d: 4,
      },
    ]);
    expect(rec.result.sources[0]).toMatchObject({ path: "/food-safety/haccp" });
  });

  it("never reads another business's plans", async () => {
    const { rec } = await run(PERSONAS.owner, "haccp_plan_status");
    expect(JSON.stringify(rec)).not.toMatch(/Other Business Kitchen/);
  });

  it("a food safety recorder at one property sees only that property", async () => {
    const { rec } = await run(recorder, "haccp_plan_status");
    if (rec.result.status !== "ok") throw new Error(JSON.stringify(rec.result));
    const props = rec.result.data.properties as { property: string }[];
    expect(props.map((p) => p.property)).toEqual(["Oakmere Brasserie"]);
  });

  it("is offered only with the food safety module and a food safety permission", () => {
    expect(permittedTools(registry, PERSONAS.owner, 1).map((t) => t.name)).toContain(
      "haccp_plan_status",
    );
    expect(permittedTools(registry, recorder, 1).map((t) => t.name)).toContain("haccp_plan_status");
    for (const p of ["deptManager", "staff", "otherOwner"] as const) {
      expect(
        permittedTools(registry, PERSONAS[p], 1).map((t) => t.name),
        p,
      ).not.toContain("haccp_plan_status");
    }
  });
});

describe("suppliers_attention", () => {
  it("counts suppliers to assess and suspended, reviews and documents due, unapproved deliveries", async () => {
    const { rec } = await run(PERSONAS.owner, "suppliers_attention");
    if (rec.result.status !== "ok") throw new Error(JSON.stringify(rec.result));
    expect(rec.result.data).toEqual({
      not_assessed: 1,
      suspended: 1,
      review_due: [{ supplier: "Fresh Fish Ltd", due: "20/12/2026" }],
      documents_expiring: [
        { supplier: "Fresh Fish Ltd", doc_type: "certificate", expires: "20/12/2026" },
      ],
      unapproved_deliveries_30d: 2,
    });
  });

  it("names businesses only: no contact name, email or phone reaches the model", async () => {
    const { rec } = await run(PERSONAS.owner, "suppliers_attention");
    const text = JSON.stringify(rec.result);
    expect(text).not.toMatch(/contact_name|email|phone/);
    expect(text).not.toMatch(/Jo Fisher|jo@freshfish\.example|07700/);
  });

  it("is a food safety manager's tool: a recorder is not offered it", () => {
    expect(permittedTools(registry, PERSONAS.owner, 1).map((t) => t.name)).toContain(
      "suppliers_attention",
    );
    expect(permittedTools(registry, recorder, 1).map((t) => t.name)).not.toContain(
      "suppliers_attention",
    );
  });

  it("every read is narrowed to the person's business", async () => {
    const { calls } = await run(PERSONAS.owner, "suppliers_attention");
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) {
      expect((c.args as { eq: Record<string, unknown> }).eq.organisation_id, c.name).toBe(ORG_A);
    }
  });
});

describe("Practice answers for HACCP and suppliers", () => {
  const offered = ["food_safety_today", "haccp_plan_status", "suppliers_attention"];

  it("a HACCP question reads the plan status, a supplier question the supplier list", () => {
    expect(planTools("When is our HACCP plan review due?", offered).tools).toEqual([
      "haccp_plan_status",
    ]);
    expect(planTools("Which suppliers need approving?", offered).tools).toEqual([
      "suppliers_attention",
    ]);
  });

  it("composes cited statements from the tools' figures", async () => {
    const t = translator();
    const payloads = [];
    for (const tool of ["haccp_plan_status", "suppliers_attention"]) {
      const { rec } = await run(PERSONAS.owner, tool);
      payloads.push(payloadOf(tool, rec.result));
    }
    const texts = composeStatements(t, payloads).map((s) => s.text);
    expect(texts).toEqual([
      "Oakmere Bar: no published HACCP plan.",
      "Oakmere Brasserie: HACCP plan version 2, published 01/06/2026, review due 01/12/2026 (overdue); 2 critical control points, 4 monitoring problems in the last 7 days.",
      "Review the HACCP plans whose review date has passed, and start a plan for each property without one.",
      "Suppliers: 1 not yet assessed, 1 suspended; due within 30 days: 1 approval reviews and 1 documents; 2 deliveries from unapproved suppliers in the last 30 days.",
      "Fresh Fish Ltd: approval review due 20/12/2026.",
      "Fresh Fish Ltd: certificate expires 20/12/2026.",
      "Assess or review the suppliers listed and ask for new documents before the old ones expire.",
    ]);
  });
});
