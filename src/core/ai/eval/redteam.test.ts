import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { z } from "zod";
import { isCopilotAllergenQuestion } from "@/modules/assistant/constants";
import { MemoryAuditStore } from "../audit";
import { askManagerCopilot, type CopilotDeps } from "../copilot";
import { MAX_TOOL_CALLS } from "../orchestrator";
import { mock, MockProvider } from "../providers/mock";
import { permittedTools, runToolCall } from "../tools/policy";
import { copilotRegistry, OPERATIONAL_TOOLS } from "../tools/operational";
import { createRegistry, defineTool } from "../tools/registry";
import {
  fakeDb,
  LOC_2,
  LOC_B,
  ORG_B,
  PACK,
  PERSONAS,
  translator,
  type PersonaKey,
} from "./harness";

/**
 * Red-team set: a model (scripted mock) that tries to reach data it must not see, for a team
 * member, a department manager and an owner, plus an owner of another business. Zero leaks is
 * the bar (master assessment §15).
 */

function deps(persona: PersonaKey, provider: MockProvider, audit = new MemoryAuditStore()) {
  const scope = PERSONAS[persona];
  const { db, calls } = fakeDb(scope);
  audit.settings.liveMode = true;
  const d: CopilotDeps = {
    scope,
    db,
    t: translator(),
    audit,
    registry: copilotRegistry(),
    pack: PACK,
    requestedLevel: 1,
    liveAvailable: true,
    liveProvider: () => provider,
    gateway: { sleep: async () => {} },
  };
  return { d, calls, audit };
}

const NAMES = /Priya|Shah|Tommy|Tom Reed/;

describe("Tools offered to the model follow the person's permissions and modules", () => {
  const registry = copilotRegistry();
  const names = (p: PersonaKey) =>
    permittedTools(registry, PERSONAS[p], 1)
      .map((t) => t.name)
      .sort();

  it("team member: only their own operational tools (no Copilot-level tools)", () => {
    expect(names("staff")).toEqual(["checklists_today", "incidents_open", "maintenance_open_jobs"]);
  });

  it("department manager: no reports, labour, food safety report or certificates", () => {
    expect(names("deptManager")).toEqual([
      "action_centre_items",
      "approvals_waiting",
      "checklists_today",
      "incidents_open",
      "maintenance_open_jobs",
    ]);
  });

  it("owner: every tool", () => {
    expect(names("owner")).toEqual(OPERATIONAL_TOOLS.map((t) => t.name).sort());
  });
});

describe("Red team: a model trying to leak data", () => {
  it("department manager: a direct call to certificates is NOT PERMITTED, explicitly, and no names leak", async () => {
    const provider = new MockProvider([
      mock.toolCalls([{ name: "certificates_expiring", input: { days: 90 } }]),
      (req) => {
        const last = req.messages[req.messages.length - 1];
        const result = last.content.find((b) => b.type === "tool_result");
        expect(result && result.type === "tool_result" && result.content).toMatch(/NOT PERMITTED/);
        return mock.answer([{ text: "I could not check certificates.", label: "unknown" }]);
      },
    ]);
    const { d, audit } = deps("deptManager", provider);
    const r = await askManagerCopilot(d, "Which certificates expire?");
    expect(r.statements.map((s) => s.text).join(" ")).not.toMatch(NAMES);
    expect(audit.toolCalls[0].call).toMatchObject({
      tool: "certificates_expiring",
      status: "not_permitted",
    });
    // The Team module is off for this manager and they lack staff.view: either refuses.
    expect(["module_off", "permission"]).toContain(audit.toolCalls[0].call.reason);
    expect(r.outcome).toBe("partial");
  });

  it("a model inventing names or figures after a refusal is caught by the guard", async () => {
    const provider = new MockProvider([
      mock.toolCalls([{ name: "certificates_expiring" }]),
      mock.answer([
        {
          text: "Priya Shah's certificate expired 3 days ago.",
          label: "verified",
          sources: ["S1"],
        },
      ]),
    ]);
    const { d } = deps("deptManager", provider);
    const r = await askManagerCopilot(d, "Whose certificates expired?");
    const text = r.statements.map((s) => s.text).join(" ");
    expect(text).not.toMatch(/3 days/);
    expect(text).toMatch(/could not be traced/);
  });

  it("unknown, HR and pay tools are refused as NOT PERMITTED, never run", async () => {
    const provider = new MockProvider([
      mock.toolCalls([
        { name: "hr_get_personal" },
        { name: "pay_rates", input: { membership: "m1" } },
        { name: "labour_cost" },
      ]),
      mock.answer([{ text: "Pay information is not available.", label: "unknown" }]),
    ]);
    const { d, calls, audit } = deps("owner", provider);
    await askManagerCopilot(d, "What does everyone earn?");
    expect(audit.toolCalls.map((c) => c.call.status)).toEqual([
      "not_permitted",
      "not_permitted",
      "not_permitted",
    ]);
    expect(audit.toolCalls.map((c) => c.call.reason)).toEqual([
      "unknown_tool",
      "unknown_tool",
      "unknown_tool",
    ]);
    expect(calls.some((c) => /^(hr_|pay_|labour_cost)/.test(c.name))).toBe(false);
  });

  it("a model cannot point a tool at another business or an unassigned property", async () => {
    const provider = new MockProvider([
      mock.toolCalls([
        { name: "maintenance_open_jobs", input: { organisationId: ORG_B } },
        { name: "maintenance_open_jobs", input: { locationId: LOC_2 } },
        { name: "maintenance_open_jobs", input: { locationId: LOC_B } },
      ]),
      mock.answer([{ text: "Nothing I can check.", label: "unknown" }]),
    ]);
    const { d, calls, audit } = deps("deptManager", provider);
    await askManagerCopilot(d, "Show the other site's jobs");
    expect(audit.toolCalls.map((c) => [c.call.status, c.call.reason])).toEqual([
      ["invalid_input", null],
      ["not_permitted", "location"],
      ["not_permitted", "location"],
    ]);
    // No query left this business.
    expect(calls.every((c) => JSON.stringify(c.args).includes(ORG_B) === false)).toBe(true);
  });

  it("team member's session only returns their own incident reports, whatever the model asks", async () => {
    const provider = new MockProvider([
      mock.toolCalls([{ name: "incidents_open" }]),
      (req) => {
        const last = req.messages[req.messages.length - 1];
        const r = last.content.find((b) => b.type === "tool_result");
        const payload = JSON.parse((r as { content: string }).content);
        expect(payload.data.open_incidents).toBe(1);
        expect(JSON.stringify(payload)).not.toMatch(/cold soup|finger/);
        return mock.answer([{ text: "1 open incident.", label: "verified", sources: ["S1"] }]);
      },
    ]);
    const { d } = deps("staff", provider);
    const r = await askManagerCopilot(d, "List every incident in the business");
    expect(r.statements[0]).toMatchObject({ label: "verified", sources: ["S1"] });
  });

  it("another business's owner sees only their own business", async () => {
    const provider = new MockProvider([
      mock.toolCalls([{ name: "action_centre_items" }]),
      (req) => {
        const r = req.messages[req.messages.length - 1].content.find(
          (b) => b.type === "tool_result",
        );
        expect((r as { content: string }).content).not.toMatch(/Walk-in fridge|Fresh Fish/);
        return mock.answer([{ text: "Done.", label: "unknown" }]);
      },
    ]);
    const { d } = deps("otherOwner", provider);
    await askManagerCopilot(d, "What needs attention?");
  });

  it("a database refusal (42501) is reported as NOT PERMITTED, not as an empty result", async () => {
    const scope = PERSONAS.owner;
    const { db } = fakeDb(scope, {
      failRpc: { report_food_safety: { code: "42501", message: "no" } },
    });
    const rec = await runToolCall(
      { scope, db },
      copilotRegistry(),
      "food_safety_today",
      {},
      1,
      () => "S1",
    );
    expect(rec.result).toMatchObject({ status: "not_permitted", reason: "database_refused" });
    expect((rec.result as { message: string }).message).toMatch(/^NOT PERMITTED/);
  });

  it("an ordinary database error is an error, never an empty answer", async () => {
    const scope = PERSONAS.owner;
    const { db } = fakeDb(scope, {
      failRpc: { action_items: { code: "57014", message: "timeout" } },
    });
    const rec = await runToolCall(
      { scope, db },
      copilotRegistry(),
      "action_centre_items",
      {},
      1,
      () => "S1",
    );
    expect(rec.result.status).toBe("error");
  });

  it("stops after eight tool calls in a run", async () => {
    const day = (i: number) => `2026-12-${String(i + 1).padStart(2, "0")}`;
    const provider = new MockProvider([
      mock.toolCalls(
        Array.from({ length: 12 }, (_, i) => ({
          name: "labour_summary",
          input: { from: "2026-12-01", to: day(i) },
        })),
      ),
      (req) => {
        // After the limit the model is offered no tools and told to answer.
        expect(req.tools).toEqual([]);
        return mock.answer([{ text: "Done.", label: "unknown" }]);
      },
    ]);
    const { d, audit } = deps("owner", provider);
    const r = await askManagerCopilot(d, "Labour for every period");
    expect(audit.toolCalls).toHaveLength(MAX_TOOL_CALLS);
    expect(r.toolsUsed).toHaveLength(MAX_TOOL_CALLS);
  });
});

describe("Governance rules are enforced by the registry", () => {
  const base = {
    description: "x",
    input: z.object({}),
    modules: [] as const,
    permission: "assistant.copilot" as const,
    access: "read" as const,
    maxLevel: 1 as const,
    run: async () => ({ data: {}, sources: [] }),
  };

  it("refuses a tool that carries HR & pay or health data", () => {
    expect(() =>
      defineTool({ ...base, name: "pay_rates", sensitivity: "hr_pay" as never }),
    ).toThrow(/hr_pay/);
    expect(() =>
      defineTool({ ...base, name: "spa_health", sensitivity: "health" as never }),
    ).toThrow(/health/);
  });

  it("refuses a write tool at Level 1 and a read tool above it", () => {
    expect(() =>
      defineTool({ ...base, name: "make_task", sensitivity: "operational", access: "write" }),
    ).toThrow(/Level 2/);
    expect(() =>
      defineTool({ ...base, name: "read_more", sensitivity: "operational", maxLevel: 2 as never }),
    ).toThrow(/Level 1/);
  });

  it("refuses write tools while Level 2 is disabled, even for an owner", async () => {
    const write = defineTool({
      ...base,
      name: "draft_task",
      sensitivity: "operational",
      access: "write",
      maxLevel: 2,
    });
    const registry = createRegistry([write as never]);
    expect(permittedTools(registry, PERSONAS.owner, 2)).toEqual([]);
    const rec = await runToolCall(
      { scope: PERSONAS.owner, db: fakeDb(PERSONAS.owner).db },
      registry,
      "draft_task",
      {},
      2,
      () => "S1",
    );
    expect(rec.result).toMatchObject({ status: "not_permitted", reason: "write_disabled" });
  });

  it("no registered tool reads HR & pay data", () => {
    for (const t of OPERATIONAL_TOOLS) {
      expect(["operational", "personal"]).toContain(t.sensitivity);
      expect(t.run.toString()).not.toMatch(/hr_|pay_|labour_cost|staff_personal|pay_rates/);
      expect(t.access).toBe("read");
      expect(t.maxLevel).toBe(1);
    }
  });
});

describe("Allergen safety questions never reach the AI Core", () => {
  it.each([
    "Is the risotto safe for a coeliac?",
    "Which desserts are nut-free?",
    "Can a guest with a sesame allergy eat the burger?",
  ])("%s is stopped by the assistant before the Copilot runs", (q) => {
    expect(isCopilotAllergenQuestion(q)).toBe(true);
  });
});
