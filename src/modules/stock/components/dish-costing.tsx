import "server-only";
import { propertyLimits } from "@/core/property-limits";
import { getTranslations } from "next-intl/server";
import { Alert, Badge } from "@/components/ui/feedback";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { TableScroll } from "@/components/ui/table-scroll";
import { formatPence } from "@/core/money";
import { getCurrentProperty, listMyProperties, type Property } from "@/core/properties";
import { can, type Workspace } from "@/core/tenancy";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import type { StockUnit } from "../constants";
import { costMoved, costStatus, dishLoadError, formatPct, type CostStatus } from "../costing";
import {
  CostingLinesForm,
  DishPriceForm,
  type CostingItem,
  type CostingLine,
  type CostingSub,
} from "./costing-forms";

type SiteRow = Awaited<ReturnType<typeof siteRow>>;
type LineRow = {
  line_id: string;
  label: string;
  quantity: number;
  unit: string;
  line_cost_pence: number | null;
  matched: boolean;
};

export type DishCostingData = {
  sites: { site: Property; row: SiteRow }[];
  current: Property | null;
  yieldPortions: number;
  targetGp: number;
  lines: CostingLine[];
  items: CostingItem[];
  subRecipes: CostingSub[];
  priced: LineRow[];
  failed: boolean;
};

async function siteRow(org: string, recipeId: string, siteId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("rc_costing", { p_org: org, p_location: siteId });
  if (error) throw error;
  return (data ?? []).find((r) => r.recipe_id === recipeId) ?? null;
}

/** Whether this person sees costing on a dish: both modules and stock.manage. */
export async function showsDishCosting(ws: Workspace): Promise<boolean> {
  if (!ws.enabledModules.has("stock") || !ws.enabledModules.has("allergens")) return false;
  if (!can(ws, "stock.manage")) return false;
  const limits = await propertyLimits(ws);
  // A failed check goes on, so the section says it could not be loaded instead of vanishing.
  return limits.failed || limits.covers("stock", null);
}

/** Everything the costing section needs, in parallel. Start it before the page's own queries. */
export async function loadDishCosting(ws: Workspace, recipeId: string): Promise<DishCostingData> {
  const org = ws.organisation.id;
  const supabase = await createClient();
  const [all, { current }, limits] = await Promise.all([
    listMyProperties(ws),
    getCurrentProperty(ws),
    propertyLimits(ws),
  ]);
  // Costs only for the properties where this person runs stock.
  const properties = all.filter((p) => limits.covers("stock", p.id));
  const here = properties.find((p) => p.id === current?.id) ?? properties[0] ?? null;
  try {
    if (limits.failed) throw new Error("property limits could not be checked");
    const [costing, lines, items, subs, sites, priced] = await Promise.all([
      supabase
        .from("rc_costings")
        .select("yield_portions, target_gp_pct")
        .eq("organisation_id", org)
        .eq("recipe_id", recipeId)
        .maybeSingle(),
      supabase
        .from("rc_lines")
        .select("id, st_item_id, sub_recipe_id, quantity, unit, note, sort_order")
        .eq("organisation_id", org)
        .eq("recipe_id", recipeId)
        .order("sort_order")
        .order("id"),
      here
        ? fetchAll((from, to) =>
            supabase
              .from("st_items")
              .select("id, name, unit")
              .eq("organisation_id", org)
              .eq("location_id", here.id)
              .is("archived_at", null)
              .order("name")
              .order("id")
              .range(from, to),
          )
        : Promise.resolve({ data: [], error: null }),
      supabase
        .from("allergen_recipes")
        .select("id, name")
        .eq("organisation_id", org)
        .eq("is_sub_recipe", true)
        .is("archived_at", null)
        .neq("id", recipeId)
        .order("name")
        .limit(500),
      Promise.all(
        properties.map(async (site) => ({ site, row: await siteRow(org, recipeId, site.id) })),
      ),
      here
        ? supabase.rpc("rc_dish_lines", { p_org: org, p_recipe: recipeId, p_location: here.id })
        : Promise.resolve({ data: [], error: null }),
    ]);
    const firstError = dishLoadError({
      costed: !!costing.data,
      errors: [costing.error, lines.error, items.error, subs.error],
      pricedError: priced.error,
    });
    if (firstError) throw firstError;

    const lineRows = lines.data ?? [];
    const itemList: CostingItem[] = (items.data ?? []).map((i) => ({
      id: i.id,
      name: i.name,
      unit: i.unit as StockUnit,
    }));
    // A line saved against an item at another site still needs its name in the picker.
    const missing = lineRows
      .map((l) => l.st_item_id)
      .filter((id): id is string => !!id && !itemList.some((i) => i.id === id));
    if (missing.length) {
      const { data } = await loaded(
        supabase
          .from("st_items")
          .select("id, name, unit")
          .eq("organisation_id", org)
          .in("id", missing),
      );
      for (const i of data ?? []) itemList.push({ id: i.id, name: i.name, unit: i.unit });
    }

    return {
      sites,
      current: here,
      yieldPortions: costing.data?.yield_portions ?? 1,
      targetGp: Number(costing.data?.target_gp_pct ?? 70),
      lines: lineRows.map((l) => ({
        itemId: l.st_item_id,
        subRecipeId: l.sub_recipe_id,
        quantity: Number(l.quantity),
        unit: l.unit as StockUnit,
        note: l.note,
      })),
      items: itemList,
      subRecipes: subs.data ?? [],
      priced: (costing.data ? (priced.data ?? []) : []) as LineRow[],
      failed: false,
    };
  } catch {
    return {
      sites: [],
      current: here,
      yieldPortions: 1,
      targetGp: 70,
      lines: [],
      items: [],
      subRecipes: [],
      priced: [],
      failed: true,
    };
  }
}

const STATUS_TONE: Record<CostStatus, "danger" | "warning" | "neutral" | "success"> = {
  below: "danger",
  incomplete: "warning",
  noPrice: "neutral",
  ok: "success",
};

/** The costing card on a dish or sub-recipe page. */
export async function DishCostingSection({
  orgSlug,
  recipeId,
  isSubRecipe,
  data,
}: {
  orgSlug: string;
  recipeId: string;
  isSubRecipe: boolean;
  data: DishCostingData;
}) {
  const t = await getTranslations("stock.costing");
  const tu = await getTranslations("stock.units");
  return (
    <TintBox heading="h2" tone="peach" title={t("section.title")} description={t("section.intro")}>
      <BoxBody className="gap-6">
        {data.failed ? <Alert tone="danger">{t("errors.invalid")}</Alert> : null}

        <CostingLinesForm
          orgSlug={orgSlug}
          recipeId={recipeId}
          isSubRecipe={isSubRecipe}
          yieldPortions={data.yieldPortions}
          targetGp={data.targetGp}
          lines={data.lines}
          items={data.items}
          subRecipes={data.subRecipes}
        />

        {data.current && data.priced.length ? (
          <TableScroll label={t("section.linesAt", { site: data.current.name })}>
            <table className="w-full text-sm">
              <caption className="mb-2 text-left font-semibold">
                {t("section.linesAt", { site: data.current.name })}
              </caption>
              <thead>
                <tr className="text-muted-foreground text-left text-xs">
                  <th scope="col" className="py-2 pr-3 font-medium">
                    {t("section.item")}
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">
                    {t("section.amount")}
                  </th>
                  <th scope="col" className="py-2 text-right font-medium">
                    {t("section.lineCost")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {data.priced.map((l) => (
                  <tr key={l.line_id}>
                    <th scope="row" className="py-2 pr-3 text-left font-medium">
                      {l.label}
                    </th>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {Number(l.quantity)} {tu(l.unit as StockUnit)}
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {l.matched && l.line_cost_pence != null ? (
                        formatPence(Math.round(Number(l.line_cost_pence)))
                      ) : (
                        <Badge tone="warning">{t("status.incomplete")}</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        ) : null}

        {data.sites.length ? (
          <section aria-labelledby={`rc-sites-${recipeId}`} className="flex flex-col gap-3">
            <h3 id={`rc-sites-${recipeId}`} className="text-sm font-semibold">
              {t("section.results")}
            </h3>
            <ul className="divide-border flex flex-col divide-y">
              {data.sites.map(({ site, row }) => {
                const status = row ? costStatus(row) : "incomplete";
                return (
                  <li key={site.id} className="flex flex-col gap-3 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">{site.name}</span>
                      {row && !isSubRecipe ? (
                        <Badge tone={STATUS_TONE[status]}>{t(`status.${status}`)}</Badge>
                      ) : null}
                    </div>
                    {row ? (
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
                        <div>
                          <dt className="text-muted-foreground text-xs">
                            {t("section.costPerPortion")}
                          </dt>
                          <dd className="font-semibold tabular-nums">
                            {row.cost_pence == null ? "–" : formatPence(Math.round(row.cost_pence))}
                          </dd>
                        </div>
                        {!isSubRecipe ? (
                          <>
                            <div>
                              <dt className="text-muted-foreground text-xs">{t("columns.gp")}</dt>
                              <dd
                                className={`font-semibold tabular-nums ${status === "below" ? "text-(--danger-text)" : ""}`}
                              >
                                {row.gp_pct == null ? "–" : formatPct(row.gp_pct)}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-muted-foreground text-xs">
                                {t("columns.target")}
                              </dt>
                              <dd className="tabular-nums">{formatPct(row.target_gp_pct)}</dd>
                            </div>
                            <div>
                              <dt className="text-muted-foreground text-xs">
                                {t("columns.foodCost")}
                              </dt>
                              <dd className="tabular-nums">
                                {row.food_cost_pct == null ? "–" : formatPct(row.food_cost_pct)}
                              </dd>
                            </div>
                          </>
                        ) : null}
                      </dl>
                    ) : (
                      <p className="text-muted-foreground text-sm">{t("section.notCosted")}</p>
                    )}
                    {row && costMoved(row.cost_moved_pct) ? (
                      <p className="text-muted-foreground text-xs">
                        {t(row.cost_moved_pct! > 0 ? "costUp" : "costDown", {
                          pct: formatPct(Math.abs(row.cost_moved_pct!)),
                        })}
                      </p>
                    ) : null}
                    {row && !isSubRecipe ? (
                      <DishPriceForm
                        orgSlug={orgSlug}
                        recipeId={recipeId}
                        locationId={site.id}
                        pricePence={row.price_pence}
                        vatRate={row.vat_rate}
                      />
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
        <p className="text-muted-foreground text-xs">{t("footer")}</p>
      </BoxBody>
    </TintBox>
  );
}
