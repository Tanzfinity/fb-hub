import { DepartmentLimit } from "@/components/department-limit";
import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { OtherPropertyLine } from "@/components/other-property-line";
import { getTranslations } from "next-intl/server";
import { AutoSubmitSelect } from "@/components/forms/auto-submit-select";
import { ListRows } from "../_hubs/list-rows";
import { WordFilter } from "../_hubs/word-filter";
import { ListRow } from "@/components/ui/list-row";
import { PageHeader } from "@/components/app-shell/page-header";
import { stockHeroShown } from "@/core/hero-figures";
import { StockTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Label } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { getCurrentProperty } from "@/core/properties";
import { formatPence } from "@/core/money";
import { getWorkspace, requireModule } from "@/core/tenancy";
import {
  STOCK_CATEGORIES,
  formatQuantity,
  stockLevel,
  valuePence,
  type StockCategory,
} from "@/modules/stock/constants";
import { formatUnitCost } from "@/modules/stock/cost";
import { loadStock, requireStock } from "@/modules/stock/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("stock");
  return { title: t("title") };
}

export default async function StockPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/stock">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "stock");
  requireStock(ws);
  const t = await getTranslations("stock");
  const base = `/app/${ws.organisation.slug}/stock`;
  const category = (STOCK_CATEGORIES as readonly string[]).includes(String(sp.category))
    ? (String(sp.category) as StockCategory)
    : null;
  const showArchived = sp.archived === "1";
  const lowOnly = sp.view === "low";

  const supabase = await createClient();
  const { current } = await getCurrentProperty(ws);
  const [{ manager, here, limit, items, failed }, { data: openTake }] = await Promise.all([
    loadStock(ws, supabase, { locationId: current?.id ?? null, archived: showArchived }),
    loaded(
      current
        ? supabase
            .from("st_stocktakes")
            .select("id, started_at")
            .eq("organisation_id", ws.organisation.id)
            .eq("location_id", current.id)
            .eq("status", "in_progress")
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ),
  ]);

  const shown = items
    .filter((i) => !category || i.category === category)
    .filter((i) => !lowOnly || ["low", "out"].includes(stockLevel(i)));
  const lowCount = items.filter((i) => ["low", "out"].includes(stockLevel(i))).length;
  const stockValue = manager
    ? items.reduce((sum, i) => sum + valuePence(Math.max(i.on_hand, 0), i.unit_cost_pence ?? 0), 0)
    : null;
  const href = (q: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const next = {
      category,
      view: lowOnly ? "low" : null,
      archived: showArchived ? "1" : null,
      ...q,
    };
    for (const [k, v] of Object.entries(next)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `${base}?${s}` : base;
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={manager ? t("descriptionManager") : t("descriptionStaff")}
        actions={
          manager ? (
            <>
              {ws.enabledModules.has("allergens") ? (
                <Button asChild variant="secondary">
                  <Link href={`${base}/costing`}>{t("costing.quickLink")}</Link>
                </Button>
              ) : null}
              <Button asChild>
                <Link href={`${base}/items/new`}>{t("items.new")}</Link>
              </Button>
            </>
          ) : null
        }
      />
      <StockTabs ws={here} />
      {!failed && !showArchived && items.length === 0 ? (
        <OtherPropertyLine ws={ws} what="stock" />
      ) : null}
      {limit ? <DepartmentLimit area="stock" failed={limit.failed} /> : null}

      {openTake ? (
        <Alert tone="info">
          <span>{t("stocktakes.openBanner")}</span>{" "}
          <Link className="font-semibold underline" href={`${base}/stocktakes/${openTake.id}`}>
            {t("stocktakes.carryOn")}
          </Link>
        </Alert>
      ) : null}

      {stockHeroShown({ archived: showArchived, failed }) ? (
        <p>
          <span className={lowCount ? "font-bold text-(--danger-text)" : "font-bold"}>
            {lowCount ? `${lowCount} ${t("hero.of", { total: items.length })}` : t("hero.none")}
          </span>
          {lowCount ? ` ${t("hero.title").toLowerCase()}` : ""}
          {stockValue !== null ? (
            <>
              {" · "}
              {t("stats.value")} <span className="font-bold">{formatPence(stockValue)}</span>{" "}
              <span className="text-muted-foreground">({t("stats.valueHint").toLowerCase()})</span>
            </>
          ) : null}
        </p>
      ) : stockValue !== null ? (
        <p>
          {t("stats.value")} <span className="font-bold">{formatPence(stockValue)}</span>{" "}
          <span className="text-muted-foreground">({t("stats.valueHint").toLowerCase()})</span>
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
        <form method="get" className="flex items-center gap-2">
          {lowOnly ? <input type="hidden" name="view" value="low" /> : null}
          {showArchived ? <input type="hidden" name="archived" value="1" /> : null}
          <Label htmlFor="stock-category">{t("items.category")}</Label>
          <AutoSubmitSelect
            id="stock-category"
            name="category"
            defaultValue={category ?? ""}
            key={category ?? ""}
            className="w-auto"
          >
            <option value="">{t("allCategories")}</option>
            {STOCK_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`categories.${c}`)}
              </option>
            ))}
          </AutoSubmitSelect>
          <noscript>
            <Button type="submit" variant="secondary">
              {t("showItems")}
            </Button>
          </noscript>
        </form>
        <WordFilter
          label={t("showItems")}
          options={[
            {
              href: href({ view: null, archived: null }),
              label: t("allCategories"),
              active: !lowOnly && !showArchived,
            },
            {
              href: href({ view: lowOnly ? null : "low" }),
              label: t("lowOnly"),
              active: lowOnly,
            },
            ...(manager
              ? [
                  {
                    href: href({ archived: showArchived ? null : "1" }),
                    label: t("archivedOnly"),
                    active: showArchived,
                  },
                ]
              : []),
          ]}
        />
      </div>

      {failed ? <Alert tone="danger">{t("loadError")}</Alert> : null}

      {failed && items.length === 0 ? null : (
        <ListRows tone="peach" title={t("stats.items")} count={shown.length}>
          {shown.length === 0 ? (
            <EmptyState
              title={items.length === 0 ? t("items.noneTitle") : t("items.noneFiltered")}
              body={
                items.length === 0 ? (manager ? t("items.noneManager") : t("items.noneStaff")) : ""
              }
            />
          ) : null}
          {shown.map((item) => {
            const level = stockLevel(item);
            const short = level === "low" || level === "out";
            return (
              <ListRow
                key={item.id}
                href={`${base}/items/${item.id}`}
                title={item.name}
                fullTitle
                phoneFit
                meta={[
                  t(`categories.${item.category}`),
                  item.storage_area,
                  item.reorder_level !== null
                    ? t("items.levels", {
                        reorder: formatQuantity(item.reorder_level),
                        par: formatQuantity(item.par_level),
                      })
                    : null,
                  manager && item.unit_cost_pence
                    ? t("items.costPer", {
                        cost: formatUnitCost(item.unit_cost_pence),
                        unit: t(`unitsOne.${item.unit}`),
                      })
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                trailing={
                  <span
                    className={
                      short
                        ? "shrink-0 text-right font-bold text-(--danger-text) tabular-nums"
                        : "shrink-0 text-right font-bold tabular-nums"
                    }
                  >
                    {formatQuantity(item.on_hand)}{" "}
                    {item.on_hand === 1 ? t(`unitsOne.${item.unit}`) : t(`units.${item.unit}`)}
                    {short ? ` · ${t(`levels.${level}`)}` : ""}
                  </span>
                }
              />
            );
          })}
        </ListRows>
      )}
      <p className="text-muted-foreground text-xs">{t("disclaimer")}</p>
    </div>
  );
}
