import "server-only";
import { createClient } from "@/lib/supabase/server";
import { fetchAll, fetchInChunks } from "@/lib/supabase/fetch-all";
import type { Workspace } from "@/core/tenancy";
import { parseApprovedAllergens, parseApprovedComponents, type ApprovedAllergen } from "./format";
import type { CheckDish } from "./check";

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

/**
 * Every live dish for the Allergy check: the approved version (with its
 * components) when there is one. Dishes never approved come back with
 * approved = null, so the check can say "ask the kitchen".
 */
export async function loadCheckDishes(ws: Workspace): Promise<CheckDish[]> {
  const supabase = await createClient();
  const { data: recipes } = await fetchAll((from, to) =>
    supabase
      .from("allergen_recipes")
      .select("id, name, category, approved_version_id, review_since")
      .eq("organisation_id", ws.organisation.id)
      .eq("is_sub_recipe", false)
      .is("archived_at", null)
      .order("name")
      .order("id")
      .range(from, to),
  );
  const ids = (recipes ?? []).flatMap((r) =>
    r.approved_version_id ? [r.approved_version_id] : [],
  );
  const { data: versions } = ids.length
    ? await fetchInChunks(ids, 200, (chunk) =>
        supabase
          .from("allergen_dish_versions")
          .select(
            "id, name, category, version_no, approved_at, approved_by_name, allergens, components",
          )
          .eq("organisation_id", ws.organisation.id)
          .in("id", chunk),
      )
    : { data: [] };
  const byId = new Map((versions ?? []).map((v) => [v.id, v]));
  return (recipes ?? [])
    .map((r): CheckDish => {
      const v = r.approved_version_id ? byId.get(r.approved_version_id) : undefined;
      return {
        id: r.id,
        name: v?.name ?? r.name,
        category: v?.category ?? r.category,
        needsReview: !!r.review_since,
        approved: v
          ? {
              versionNo: v.version_no,
              approvedAt: v.approved_at,
              approvedByName: v.approved_by_name,
              allergens: parseApprovedAllergens(v.allergens),
              components: parseApprovedComponents(v.components),
            }
          : null,
      };
    })
    .sort(
      (a, b) =>
        (a.category ?? "￿").localeCompare(b.category ?? "￿", "en-GB") ||
        a.name.localeCompare(b.name, "en-GB"),
    );
}

export type StaffMenu = { id: string; name: string; recipeIds: string[] };

/** Live staff menus (named dish lists for the Allergy check), by name. */
export async function loadMenus(ws: Workspace): Promise<StaffMenu[]> {
  const supabase = await createClient();
  const [{ data: menus }, { data: dishes }] = await Promise.all([
    supabase
      .from("allergen_menus")
      .select("id, name")
      .eq("organisation_id", ws.organisation.id)
      .is("archived_at", null)
      .order("name")
      .order("id"),
    fetchAll((from, to) =>
      supabase
        .from("allergen_menu_dishes")
        .select("menu_id, recipe_id")
        .eq("organisation_id", ws.organisation.id)
        .order("menu_id")
        .order("recipe_id")
        .range(from, to),
    ),
  ]);
  const byMenu = new Map<string, string[]>();
  for (const d of dishes ?? [])
    byMenu.set(d.menu_id, [...(byMenu.get(d.menu_id) ?? []), d.recipe_id]);
  return (menus ?? []).map((m) => ({ id: m.id, name: m.name, recipeIds: byMenu.get(m.id) ?? [] }));
}
