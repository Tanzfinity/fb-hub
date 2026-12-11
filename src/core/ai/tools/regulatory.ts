import { z } from "zod";
import { formatDate } from "@/core/time";
import { defineTool, unwrap, type ToolContext } from "./registry";

/**
 * Regulatory Intelligence tools (plan 2026-12-11 R3, Task 5). Read-only, Level 1, department
 * level and up, `regulatory.view`, module `regulatory_intelligence`. Shared Library items are
 * platform data the reader can see through RLS; obligations and control links are the business's
 * own. An explanation is given only for a verified version (the database hides AI explanations
 * of unverified versions too). Core may not import modules, so the explanation is picked here
 * with a light shape check rather than the reader's `explanationFor()`.
 */

const MODULES = ["regulatory_intelligence"] as const;
const common = {
  modules: MODULES,
  permission: "regulatory.view",
  sensitivity: "operational",
  access: "read",
  maxLevel: 1,
  minLevel: "department",
  departmentScoped: false,
} as const;

const CATEGORIES = [
  "food_safety",
  "health_safety",
  "fire_safety",
  "employment",
  "licensing",
  "environment",
  "data_protection",
  "accessibility",
  "consumer",
  "industry_guidance",
  "other",
] as const;

/** ILIKE pattern for a literal phrase: %, _ and \ are escaped. Pure. */
export function likePattern(query: string): string {
  return `%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

type ItemRow = {
  id: string;
  title: string;
  authority: string | null;
  status: string;
  categories: string[];
  jurisdictions: string[];
  effective_from: string | null;
};

const VISIBLE = ["verified", "analysed"];

const itemOut = (r: ItemRow) => ({
  id: r.id,
  title: r.title,
  authority: r.authority,
  status: r.status,
  label: r.status === "verified" ? "verified_fact" : "not_yet_verified",
  categories: r.categories,
  jurisdictions: r.jurisdictions,
  effective_from: r.effective_from ? formatDate(r.effective_from) : null,
});

export const regSearchTool = defineTool({
  ...common,
  name: "reg_search",
  description:
    "Searches the shared regulations Library by title: laws and official guidance Taventra monitors. Returns up to 10 verified or analysed items that cover the business's nations (or all nations), each labelled verified_fact or not_yet_verified. Information only, never legal advice.",
  input: z
    .object({
      query: z.string().trim().min(2).max(80).describe("Words from the title, e.g. allergens."),
      category: z.enum(CATEGORIES).optional(),
    })
    .strict(),
  async run(ctx, input) {
    const nations = unwrap(
      await ctx.db
        .from("locations")
        .select("nation")
        .eq("organisation_id", ctx.scope.organisationId),
    ) as { nation: string | null }[];
    let q = ctx.db
      .from("reg_items")
      .select("id, title, authority, status, categories, jurisdictions, effective_from")
      .ilike("title", likePattern(input.query))
      .in("status", VISIBLE);
    if (input.category) q = q.overlaps("categories", [input.category]);
    const rows = (unwrap(await q.order("title").order("id").limit(50)) as ItemRow[]).filter((r) =>
      VISIBLE.includes(r.status),
    );
    const known = nations.map((n) => n.nation).filter((n): n is string => !!n);
    const covers = (r: ItemRow) =>
      r.jurisdictions.length === 0 ||
      known.length === 0 ||
      known.length < nations.length ||
      r.jurisdictions.some((j) => known.includes(j));
    const items = rows.filter(covers).slice(0, 10).map(itemOut);
    return {
      data: { items },
      sources: [
        {
          kind: "table",
          name: "reg_items",
          period: null,
          locationId: null,
          rows: items.length,
          path: "/regulatory",
        },
      ],
    };
  },
});

type Claim = { text: string; anchors: string[]; quote: string };
const isClaims = (v: unknown): v is Claim[] =>
  Array.isArray(v) && v.every((c) => c && typeof (c as Claim).text === "string");

/** The newest live explanation, else the newest practice one; rows not in the form are skipped. */
function pickExplanation(rows: { method: string; fields: unknown; created_at: string }[]) {
  for (const method of ["ai_live", "ai_practice"]) {
    const row = rows
      .filter((r) => r.method === method)
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
      .find((r) => {
        const f = r.fields as Record<string, unknown> | null;
        return (
          !!f &&
          isClaims(f.points) &&
          isClaims(f.duties) &&
          isClaims(f.dates) &&
          Array.isArray(f.still_to_verify)
        );
      });
    if (row) {
      const f = row.fields as Record<string, unknown>;
      const text = (list: unknown) => (list as Claim[]).slice(0, 8).map((c) => c.text);
      return {
        method,
        points: text(f.points),
        duties: text(f.duties),
        dates: (f.dates as (Claim & { date?: string; kind?: string })[])
          .slice(0, 8)
          .map((d) => ({ text: d.text, date: d.date ? formatDate(d.date) : null, kind: d.kind })),
        still_to_verify: (f.still_to_verify as unknown[])
          .filter((s) => typeof s === "string")
          .slice(0, 10),
      };
    }
  }
  return null;
}

export const regItemTool = defineTool({
  ...common,
  name: "reg_item",
  description:
    "One item from the regulations Library: its facts (labelled verified_fact or not_yet_verified), up to 5 section headings and, only once its version is verified, the plain-English explanation checked against the official text. Information only, never legal advice.",
  input: z.object({ itemId: z.uuid() }).strict(),
  async run(ctx, input) {
    const item = (await ctx.db
      .from("reg_items")
      .select(
        "id, title, authority, status, categories, jurisdictions, effective_from, current_version_id",
      )
      .eq("id", input.itemId)
      .maybeSingle()) as {
      data: (ItemRow & { current_version_id: string | null }) | null;
      error: { code?: string; message: string } | null;
    };
    if (item.error) unwrap(item);
    if (!item.data) {
      return { data: { item: null }, sources: [] };
    }
    const versionId = item.data.current_version_id;
    const [verifications, analyses, headings] = versionId
      ? await Promise.all([
          ctx.db
            .from("reg_verifications")
            .select("decision")
            .eq("version_id", versionId)
            .eq("decision", "verified")
            .limit(1),
          ctx.db
            .from("reg_analyses")
            .select("method, fields, created_at")
            .eq("version_id", versionId)
            .in("method", ["ai_practice", "ai_live"])
            .order("created_at", { ascending: false })
            .limit(20),
          ctx.db
            .from("reg_version_sections")
            .select("anchor, heading")
            .eq("version_id", versionId)
            .order("ord")
            .order("id")
            .limit(20),
        ])
      : [
          { data: [], error: null },
          { data: [], error: null },
          { data: [], error: null },
        ];
    const verified = (unwrap(verifications) as unknown[]).length > 0;
    const explanation = verified
      ? pickExplanation(
          unwrap(analyses) as { method: string; fields: unknown; created_at: string }[],
        )
      : null;
    const heads = (unwrap(headings) as { heading: string | null }[])
      .map((h) => h.heading)
      .filter((h): h is string => !!h)
      .slice(0, 5);
    return {
      data: { item: itemOut(item.data), verified, explanation, headings: heads },
      sources: [
        {
          kind: "table",
          name: "reg_items",
          period: null,
          locationId: null,
          rows: 1,
          path: `/regulatory/item/${item.data.id}`,
        },
      ],
    };
  },
});

type ObligationRow = {
  id: string;
  item_id: string;
  requirement: string;
  responsible_role: string | null;
  effective_from: string | null;
  review_due: string | null;
  status: string;
};

async function itemTitles(ctx: ToolContext, ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  const rows = unwrap(
    await ctx.db
      .from("reg_items")
      .select("id, title")
      .in("id", [...new Set(ids)]),
  ) as { id: string; title: string }[];
  return new Map(rows.map((r) => [r.id, r.title]));
}

export const regObligationsTool = defineTool({
  ...common,
  name: "reg_obligations",
  description:
    "The business's own regulatory obligations: what it decided it must do, who is responsible, when it applies from and when it is next reviewed. 'open' (the default) lists those still needing action. Up to 25, review date first.",
  input: z.object({ status: z.enum(["open", "all"]).optional() }).strict(),
  async run(ctx, input) {
    let q = ctx.db
      .from("reg_obligations")
      .select("id, item_id, requirement, responsible_role, effective_from, review_due, status")
      .eq("organisation_id", ctx.scope.organisationId);
    if ((input.status ?? "open") === "open") q = q.eq("status", "action_required");
    const rows = unwrap(
      await q.order("review_due", { ascending: true, nullsFirst: false }).order("id").limit(25),
    ) as ObligationRow[];
    const titles = await itemTitles(
      ctx,
      rows.map((r) => r.item_id),
    );
    const obligations = rows.map((r) => ({
      requirement: r.requirement,
      item: titles.get(r.item_id) ?? null,
      responsible_role: r.responsible_role,
      effective_from: r.effective_from ? formatDate(r.effective_from) : null,
      review_due: r.review_due ? formatDate(r.review_due) : null,
      status: r.status,
    }));
    return {
      data: { obligations },
      sources: [
        {
          kind: "table",
          name: "reg_obligations",
          period: null,
          locationId: null,
          rows: obligations.length,
          path: "/regulatory",
        },
      ],
    };
  },
});

/** Where each control kind's record lives and the column that names it. */
const CONTROL_TABLES: Record<string, { table: string; label: string }> = {
  checklist_template: { table: "checklist_templates", label: "name" },
  audit_template: { table: "au_templates", label: "name" },
  sop: { table: "sop_documents", label: "title" },
  mt_asset: { table: "mt_assets", label: "name" },
  certificate_type: { table: "qualification_types", label: "name" },
  refusals_log: { table: "locations", label: "name" },
};

export const regControlsTool = defineTool({
  ...common,
  name: "reg_controls",
  description:
    "The checks the business linked to its obligations for one Library item: checklists, audits, procedures, HACCP plans, equipment, certificate types or refusals logs, each with its name. Up to 25.",
  input: z.object({ itemId: z.uuid() }).strict(),
  async run(ctx, input) {
    const org = ctx.scope.organisationId;
    const obligations = unwrap(
      await ctx.db
        .from("reg_obligations")
        .select("id")
        .eq("organisation_id", org)
        .eq("item_id", input.itemId)
        .limit(200),
    ) as { id: string }[];
    const links = obligations.length
      ? (unwrap(
          await ctx.db
            .from("reg_control_links")
            .select("kind, ref_id")
            .eq("organisation_id", org)
            .in(
              "obligation_id",
              obligations.map((o) => o.id),
            )
            .order("kind")
            .order("ref_id")
            .limit(25),
        ) as { kind: string; ref_id: string }[])
      : [];
    const labels = new Map<string, string>();
    await Promise.all(
      Object.entries(CONTROL_TABLES).map(async ([kind, spec]) => {
        const ids = links.filter((l) => l.kind === kind).map((l) => l.ref_id);
        if (!ids.length) return;
        const rows = unwrap(
          await ctx.db
            .from(spec.table as "locations")
            .select(`id, ${spec.label}` as "id, name")
            .eq("organisation_id", org)
            .in("id", ids),
        ) as unknown as Record<string, string>[];
        for (const r of rows) labels.set(`${kind}:${r.id}`, r[spec.label]);
      }),
    );
    const controls = links.map((l) => ({
      kind: l.kind,
      name: labels.get(`${l.kind}:${l.ref_id}`) ?? null,
    }));
    return {
      data: { controls },
      sources: [
        {
          kind: "table",
          name: "reg_control_links",
          period: null,
          locationId: null,
          rows: controls.length,
          path: `/regulatory/item/${input.itemId}`,
        },
      ],
    };
  },
});

export const REGULATORY_TOOLS = [
  regSearchTool,
  regItemTool,
  regObligationsTool,
  regControlsTool,
] as const;
