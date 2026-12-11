import { analysisFieldsSchema, type AnalysisFields } from "./schema";

export type Explanation = { method: "ai_practice" | "ai_live"; fields: AnalysisFields };

const RANK: Record<string, number> = { ai_live: 2, ai_practice: 1 };

/**
 * The explanation the reader shows for a version: the newest live one, else the newest practice one.
 * Rows that are not in the fixed form are ignored. Pure.
 */
export function explanationFor(
  rows: readonly { method: string; fields: unknown; created_at: string }[],
): Explanation | null {
  let best: { rank: number; at: string; out: Explanation } | null = null;
  for (const r of rows) {
    const rank = RANK[r.method];
    if (!rank) continue;
    const parsed = analysisFieldsSchema.safeParse(r.fields);
    if (!parsed.success) continue;
    if (best && (rank < best.rank || (rank === best.rank && r.created_at <= best.at))) continue;
    best = {
      rank,
      at: r.created_at,
      out: { method: r.method as Explanation["method"], fields: parsed.data },
    };
  }
  return best?.out ?? null;
}
