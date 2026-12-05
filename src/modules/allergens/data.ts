import "server-only";
import { createClient } from "@/lib/supabase/server";
import { fetchAll, fetchInChunks } from "@/lib/supabase/fetch-all";
import type { Workspace } from "@/core/tenancy";
import { parseApprovedAllergens, type ApprovedAllergen } from "./format";

export type ChartRow = {
  id: string;
  name: string;
  category: string | null;
  versionNo: number;
  approvedAt: string;
  approvedByName: string;
  needsReview: boolean;
  allergens: ApprovedAllergen[];
};

/**
 * Approved dish versions only, for the allergen chart and its CSV. A dish that
 * needs review still shows its last approved version, flagged.
 */
export async function loadApprovedChart(ws: Workspace): Promise<ChartRow[]> {
  const supabase = await createClient();
  const { data: recipes } = await fetchAll((from, to) =>
    supabase
      .from("allergen_recipes")
      .select("id, name, category, approved_version_id, review_since")
      .eq("organisation_id", ws.organisation.id)
      .eq("is_sub_recipe", false)
      .is("archived_at", null)
      .not("approved_version_id", "is", null)
      .order("name")
      .order("id")
      .range(from, to),
  );
  const ids = (recipes ?? []).map((r) => r.approved_version_id!);
  if (!ids.length) return [];
  const { data: versions } = await fetchInChunks(ids, 200, (chunk) =>
    supabase
      .from("allergen_dish_versions")
      .select("id, name, category, version_no, approved_at, approved_by_name, allergens")
      .eq("organisation_id", ws.organisation.id)
      .in("id", chunk),
  );
  const byId = new Map((versions ?? []).map((v) => [v.id, v]));
  return (recipes ?? [])
    .flatMap((r) => {
      const v = byId.get(r.approved_version_id!);
      if (!v) return [];
      // Name and category as approved: staff see what a manager signed off.
      return [
        {
          id: r.id,
          name: v.name,
          category: v.category,
          versionNo: v.version_no,
          approvedAt: v.approved_at,
          approvedByName: v.approved_by_name,
          needsReview: !!r.review_since,
          allergens: parseApprovedAllergens(v.allergens),
        },
      ];
    })
    .sort(
      (a, b) =>
        (a.category ?? "￿").localeCompare(b.category ?? "￿", "en-GB") ||
        a.name.localeCompare(b.name, "en-GB"),
    );
}
