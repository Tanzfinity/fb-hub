import { describe, expect, it } from "vitest";
import type { Supabase } from "@/core/server-action";
import { PERSONAS } from "../eval/harness";
import { createRegistry, type ToolContext } from "./registry";
import { REGULATORY_TOOLS, regItemTool, regSearchTool } from "./regulatory";

type Call = { table: string; op: string; args: unknown[] };

/** A query builder that records every call and answers each table with fixed rows. */
function fakeDb(tables: Record<string, Record<string, unknown>[]>) {
  const calls: Call[] = [];
  const db = {
    from(table: string) {
      const q: Record<string, unknown> = {};
      for (const op of ["select", "eq", "in", "ilike", "overlaps", "order", "limit", "is", "neq"]) {
        q[op] = (...args: unknown[]) => {
          calls.push({ table, op, args });
          return q;
        };
      }
      q.maybeSingle = () => Promise.resolve({ data: tables[table]?.[0] ?? null, error: null });
      q.then = (ok: (v: unknown) => unknown) =>
        Promise.resolve({ data: tables[table] ?? [], error: null }).then(ok);
      return q;
    },
  };
  return { db: db as unknown as Supabase, calls };
}

const fields = {
  points: [{ text: "Point", anchors: ["s1"], quote: "quoted words here" }],
  duties: [],
  dates: [],
  still_to_verify: [],
};

describe("regulatory Assistant tools", () => {
  it("every tool passes the registry's rules", () => {
    expect(() => createRegistry(REGULATORY_TOOLS as never)).not.toThrow();
    expect(REGULATORY_TOOLS.map((t) => t.name)).toEqual([
      "reg_search",
      "reg_item",
      "reg_obligations",
      "reg_controls",
    ]);
  });

  it("search escapes wildcards and keeps only verified or analysed items", async () => {
    const { db, calls } = fakeDb({
      locations: [],
      reg_items: [
        {
          id: "i1",
          title: "A",
          authority: null,
          status: "verified",
          categories: [],
          jurisdictions: [],
          effective_from: null,
        },
        {
          id: "i2",
          title: "B",
          authority: null,
          status: "awaiting_verification",
          categories: [],
          jurisdictions: [],
          effective_from: null,
        },
      ],
    });
    const ctx: ToolContext = { scope: PERSONAS.owner, db };
    const out = await regSearchTool.run(ctx, { query: "50%_off" });
    const ilike = calls.find((c) => c.op === "ilike");
    expect(ilike?.args).toEqual(["title", "%50\\%\\_off%"]);
    const status = calls.find((c) => c.table === "reg_items" && c.op === "in");
    expect(status?.args).toEqual(["status", ["verified", "analysed"]]);
    expect((out.data.items as { id: string }[]).map((i) => i.id)).toEqual(["i1"]);
    expect(out.sources[0].path).toBe("/regulatory");
  });

  it("an item's explanation is given only when its version is verified", async () => {
    const item = {
      id: "i1",
      title: "A",
      authority: null,
      status: "analysed",
      categories: [],
      jurisdictions: [],
      effective_from: null,
      current_version_id: "v1",
    };
    const unverified = fakeDb({
      reg_items: [item],
      reg_verifications: [],
      reg_analyses: [{ method: "ai_practice", fields, created_at: "2026-12-11T10:00:00Z" }],
      reg_version_sections: [{ anchor: "s1", heading: "Section 1" }],
    });
    const a = await regItemTool.run(
      { scope: PERSONAS.owner, db: unverified.db },
      { itemId: "11111111-1111-4111-8111-111111111111" },
    );
    expect(a.data.explanation).toBeNull();
    expect(a.data.verified).toBe(false);

    const verified = fakeDb({
      reg_items: [{ ...item, status: "verified" }],
      reg_verifications: [{ decision: "verified" }],
      reg_analyses: [{ method: "ai_practice", fields, created_at: "2026-12-11T10:00:00Z" }],
      reg_version_sections: [{ anchor: "s1", heading: "Section 1" }],
    });
    const b = await regItemTool.run(
      { scope: PERSONAS.owner, db: verified.db },
      { itemId: "11111111-1111-4111-8111-111111111111" },
    );
    expect(b.data.explanation).toMatchObject({ method: "ai_practice" });
    expect(b.data.headings).toEqual(["Section 1"]);
  });
});
