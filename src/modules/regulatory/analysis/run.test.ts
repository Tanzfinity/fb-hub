import { describe, expect, it } from "vitest";
import { AiGateway } from "@/core/ai/gateway";
import { MockProvider } from "@/core/ai/providers/mock";
import type { AiResponse } from "@/core/ai/types";
import { analyseWaiting, type Rpc } from "./run";

const entry = (id: string) => ({
  version_id: id,
  item_id: `item-${id}`,
  title: `Doc ${id}`,
  authority: "FSA",
  changes: null,
  sections: [
    { anchor: "intro", heading: null, body: "Food businesses must keep records for two years." },
  ],
});

function fakeRpc(queue: unknown[], refuseLiveAfter = Infinity) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  let live = 0;
  const rpc: Rpc = async (fn, args) => {
    calls.push({ fn, args });
    if (fn === "reg_admin_analysis_queue") return { data: queue, error: null };
    if (fn === "reg_admin_record_analysis") {
      if (args.p_method === "ai_live" && ++live > refuseLiveAfter) {
        return { data: null, error: { code: "P0001", message: "ai_live_refused" } };
      }
      return { data: "analysis-id", error: null };
    }
    if (fn === "reg_admin_record_analysis_failure") return { data: null, error: null };
    return { data: null, error: { message: "unknown" } };
  };
  return { rpc, calls };
}

const reply = (text: string): AiResponse => ({
  content: [{ type: "text", text }],
  stopReason: "end",
  usage: { inputTokens: 500, outputTokens: 200 },
  model: "mock",
});

const liveJson = JSON.stringify({
  points: [
    { text: "Keep records", anchors: ["intro"], quote: "must keep records for two years" },
    { text: "Invented", anchors: ["intro"], quote: "must register with the council" },
  ],
  duties: [],
  dates: [],
  still_to_verify: [],
});

describe("analyseWaiting", () => {
  it("records a practice explanation for each waiting version", async () => {
    const { rpc, calls } = fakeRpc([entry("v1"), entry("v2")]);
    const r = await analyseWaiting({ rpc, live: null });
    expect(r).toEqual({
      method: "ai_practice",
      recorded: 2,
      failed: 0,
      dropped: 0,
      stoppedForBudget: false,
    });
    const recs = calls.filter((c) => c.fn === "reg_admin_record_analysis");
    expect(recs.map((c) => c.args.p_version)).toEqual(["v1", "v2"]);
    expect(recs[0].args.p_method).toBe("ai_practice");
    expect(calls[0].args).toEqual({ p_limit: 10, p_method: "ai_practice" });
  });

  it("records a live reply with an unmatched claim removed", async () => {
    const { rpc, calls } = fakeRpc([entry("v1")]);
    const provider = new MockProvider([reply("```json\n" + liveJson + "\n```")]);
    const r = await analyseWaiting({
      rpc,
      live: { gateway: () => new AiGateway(provider), proof: "p".repeat(40) },
    });
    expect(r).toMatchObject({ method: "ai_live", recorded: 1, failed: 0, dropped: 1 });
    const rec = calls.find((c) => c.fn === "reg_admin_record_analysis")!;
    const fields = rec.args.p_fields as { points: unknown[]; still_to_verify: string[] };
    expect(fields.points).toHaveLength(1);
    expect(fields.still_to_verify).toHaveLength(1);
    expect(rec.args.p_proof).toBe("p".repeat(40));
    expect((rec.args.p_run as { cost_millipence: number }).cost_millipence).toBeGreaterThan(0);
    expect(provider.requests[0].tools).toEqual([]);
  });

  it("logs a failure for a reply that is not the fixed form and carries on", async () => {
    const { rpc, calls } = fakeRpc([entry("v1"), entry("v2")]);
    const provider = new MockProvider([reply("Sorry, I cannot."), reply(liveJson)]);
    const r = await analyseWaiting({
      rpc,
      live: { gateway: () => new AiGateway(provider), proof: "p".repeat(40) },
    });
    expect(r).toMatchObject({ recorded: 1, failed: 1 });
    expect(calls.filter((c) => c.fn === "reg_admin_record_analysis_failure")).toHaveLength(1);
  });

  it("stops when the database refuses for budget", async () => {
    const { rpc } = fakeRpc([entry("v1"), entry("v2"), entry("v3")], 1);
    const provider = new MockProvider([reply(liveJson)]);
    const r = await analyseWaiting({
      rpc,
      live: { gateway: () => new AiGateway(provider), proof: "p".repeat(40) },
    });
    expect(r).toMatchObject({ recorded: 1, stoppedForBudget: true });
    expect(provider.requests).toHaveLength(2);
  });
});
