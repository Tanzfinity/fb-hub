import { DepartmentLimit } from "@/components/department-limit";
import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import {
  Calculator,
  ChevronRight,
  ClipboardList,
  Package,
  Plus,
  Trash2,
  Truck,
} from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { formatLongDate } from "@/core/time";
import { HeroCard } from "@/components/ui/hero-card";
import { stockHeroShown } from "@/core/hero-figures";
import { StockTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProperty } from "@/core/properties";
import { formatPence } from "@/core/money";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { cn } from "@/lib/utils";
import {
  LEVEL_TONE,
  STOCK_CATEGORIES,
  formatQuantity,
  stockLevel,
  valuePence,
  type StockCategory,
} from "@/modules/stock/constants";
import { loadStock } from "@/modules/stock/data";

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
    current
      ? supabase
          .from("st_stocktakes")
          .select("id, started_at")
          .eq("organisation_id", ws.organisation.id)
          .eq("location_id", current.id)
          .eq("status", "in_progress")
          .maybeSingle()
      : Promise.resolve({ data: null }),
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
        kicker={[formatLongDate(new Date()), current?.name].filter(Boolean).join(" · ")}
        title={t("title")}
        description={manager ? t("descriptionManager") : t("descriptionStaff")}
        actions={
          manager ? (
            <Button asChild>
              <Link href={`${base}/items/new`}>
                <Plus aria-hidden />
                {t("items.new")}
              </Link>
            </Button>
          ) : null
        }
      />
      <StockTabs ws={here} />
      {limit ? <DepartmentLimit area="stock" failed={limit.failed} /> : null}

      {openTake ? (
        <Alert tone="info">
          <span>{t("stocktakes.openBanner")}</span>{" "}
          <Link className="font-semibold underline" href={`${base}/stocktakes/${openTake.id}`}>
            {t("stocktakes.carryOn")}
          </Link>
        </Alert>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <QuickLink href={`${base}/waste`} icon={Trash2} label={t("quick.waste")} />
        <QuickLink href={`${base}/deliveries`} icon={Truck} label={t("quick.delivery")} />
        <QuickLink href={`${base}/stocktakes`} icon={ClipboardList} label={t("quick.count")} />
        {manager ? (
          <QuickLink href={`${base}/order`} icon={Package} label={t("quick.order")} />
        ) : null}
        {manager && ws.enabledModules.has("allergens") ? (
          <QuickLink href={`${base}/costing`} icon={Calculator} label={t("costing.quickLink")} />
        ) : null}
      </div>

      {stockHeroShown({ archived: showArchived, failed }) ? (
        <HeroCard
          title={t("hero.title")}
          value={lowCount}
          unit={t("hero.of", { total: items.length })}
          zeroNote={t("hero.none")}
          href={href({ view: "low" })}
          linkLabel={t("hero.link")}
        />
      ) : null}

      <dl className="grid grid-cols-2 gap-3">
        <Stat label={t("stats.items")} value={String(items.length)} />
        {stockValue !== null ? (
          <Stat
            label={t("stats.value")}
            value={formatPence(stockValue)}
            hint={t("stats.valueHint")}
          />
        ) : null}
      </dl>

      <nav aria-label={t("filtersLabel")} className="flex flex-wrap gap-2">
        <Chip href={href({ category: null })} active={!category}>
          {t("allCategories")}
        </Chip>
        {STOCK_CATEGORIES.map((c) => (
          <Chip key={c} href={href({ category: c })} active={category === c}>
            {t(`categories.${c}`)}
          </Chip>
        ))}
        <Chip href={href({ view: lowOnly ? null : "low" })} active={lowOnly}>
          {t("lowOnly")}
        </Chip>
        {manager ? (
          <Chip href={href({ archived: showArchived ? null : "1" })} active={showArchived}>
            {t("archivedOnly")}
          </Chip>
        ) : null}
      </nav>

      {failed ? <Alert tone="danger">{t("loadError")}</Alert> : null}

      {shown.length === 0 ? (
        <EmptyState
          icon={Package}
          title={items.length === 0 ? t("items.noneTitle") : t("items.noneFiltered")}
          body={items.length === 0 ? (manager ? t("items.noneManager") : t("items.noneStaff")) : ""}
          action={
            items.length === 0 && manager ? (
              <Button asChild>
                <Link href={`${base}/items/new`}>
                  <Plus aria-hidden />
                  {t("items.new")}
                </Link>
              </Button>
            ) : null
          }
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-border divide-y">
              {shown.map((item) => {
                const level = stockLevel(item);
                return (
                  <li key={item.id}>
                    <Link
                      href={`${base}/items/${item.id}`}
                      className="hover:bg-surface-muted flex items-center gap-3 px-4 py-3 sm:px-6"
                    >
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className="truncate font-semibold">{item.name}</span>
                        <span className="text-muted-foreground flex flex-wrap items-center gap-1.5 text-xs">
                          <span>{t(`categories.${item.category}`)}</span>
                          {item.storage_area ? <span>· {item.storage_area}</span> : null}
                          {item.reorder_level !== null ? (
                            <span>
                              ·{" "}
                              {t("items.levels", {
                                reorder: formatQuantity(item.reorder_level),
                                par: formatQuantity(item.par_level),
                              })}
                            </span>
                          ) : null}
                          {manager && item.unit_cost_pence ? (
                            <span>
                              ·{" "}
                              {t("items.costPer", {
                                cost: formatPence(item.unit_cost_pence),
                                unit: t(`unitsOne.${item.unit}`),
                              })}
                            </span>
                          ) : null}
                        </span>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <span className="font-semibold tabular-nums">
                          {formatQuantity(item.on_hand)}{" "}
                          <span className="text-muted-foreground text-sm font-normal">
                            {item.on_hand === 1
                              ? t(`unitsOne.${item.unit}`)
                              : t(`units.${item.unit}`)}
                          </span>
                        </span>
                        {level !== "ok" && level !== "untracked" ? (
                          <Badge tone={LEVEL_TONE[level]}>{t(`levels.${level}`)}</Badge>
                        ) : null}
                      </div>
                      <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}
      <p className="text-muted-foreground text-xs">{t("disclaimer")}</p>
    </div>
  );
}

function QuickLink({
  href,
  icon: Icon,
  label,
}: {
  href: string;
  icon: typeof Package;
  label: string;
}) {
  return (
    <Link
      href={href}
      className="bg-surface shadow-card hover:bg-surface-muted flex min-h-12 items-center gap-2 rounded-[20px] border border-(--card-edge) px-4 py-3 text-sm font-semibold"
    >
      <Icon className="text-primary size-5 shrink-0" aria-hidden />
      {label}
    </Link>
  );
}

function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "warning";
}) {
  return (
    <div className="bg-surface shadow-card rounded-[20px] border border-(--card-edge) p-4">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd
        className={cn("text-2xl font-semibold tabular-nums", tone === "warning" && "text-warning")}
      >
        {value}
      </dd>
      {hint ? <dd className="text-muted-foreground text-xs">{hint}</dd> : null}
    </div>
  );
}

function Chip({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-h-11 items-center rounded-full px-4 text-[13px] font-bold whitespace-nowrap sm:min-h-9",
        active
          ? "bg-ink text-ink-foreground"
          : "bg-surface-muted text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </Link>
  );
}
