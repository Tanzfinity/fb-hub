import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Trash2 } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { StockTabs } from "@/components/app-shell/section-tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { formatPence } from "@/core/money";
import { displayName, listPeople } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, requireModule } from "@/core/tenancy";
import {
  addDays,
  formatDate,
  formatDateTime,
  formatLongDate,
  isoDateDaysAgo,
  londonToday,
} from "@/core/time";
import { QuickWaste } from "@/modules/stock/components/quick-waste";
import { formatQuantity } from "@/modules/stock/constants";
import { loadStock, stockAccess } from "@/modules/stock/data";
import {
  mondayOf,
  oftenWasted,
  topWaste,
  wasteWeekTotals,
  type WasteWeekRow,
} from "@/modules/stock/waste";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("stock");
  return { title: t("waste.title") };
}

export default async function StockWastePage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/stock/waste">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "stock");
  const t = await getTranslations("stock");
  const base = `/app/${ws.organisation.slug}/stock`;
  const supabase = await createClient();
  const { current } = await getCurrentProperty(ws);
  const { manager, here } = await stockAccess(ws, current?.id ?? null);
  const thisWeek = mondayOf(londonToday())!;
  const askedWeek = typeof sp.week === "string" ? mondayOf(sp.week) : null;
  const week = askedWeek && askedWeek <= thisWeek ? askedWeek : thisWeek;
  const [{ items, failed }, { data: recent }, people, { data: lately }, weekResult] =
    await Promise.all([
      loadStock(ws, supabase, { locationId: current?.id ?? null }),
      current
        ? supabase
            .from("st_movements")
            .select("id, item_id, quantity_change, reason, note, recorded_by, occurred_at")
            .eq("organisation_id", ws.organisation.id)
            .eq("location_id", current.id)
            .eq("kind", "waste")
            .order("occurred_at", { ascending: false })
            .order("id")
            .limit(30)
        : Promise.resolve({ data: [] }),
      listPeople(ws),
      // The last four weeks of waste here, for the often-wasted buttons (no costs).
      current
        ? fetchAll<{ item_id: string; occurred_at: string }>((from, to) =>
            supabase
              .from("st_movements")
              .select("item_id, occurred_at")
              .eq("organisation_id", ws.organisation.id)
              .eq("location_id", current.id)
              .eq("kind", "waste")
              .gte("occurred_at", `${isoDateDaysAgo(28)}T00:00:00Z`)
              .order("occurred_at", { ascending: false })
              .order("id")
              .range(from, to),
          )
        : Promise.resolve({ data: [] as { item_id: string; occurred_at: string }[] }),
      current && manager
        ? supabase.rpc("st_waste_week", {
            p_organisation_id: ws.organisation.id,
            p_location_id: current.id,
            p_week_start: week,
          })
        : Promise.resolve(null),
    ]);
  const weekRows = (weekResult?.data ?? []) as WasteWeekRow[];
  const weekFailed = Boolean(weekResult?.error);
  const top = topWaste(weekRows);
  const totals = wasteWeekTotals(weekRows);
  const preselect =
    typeof sp.item === "string" && items.some((i) => i.id === sp.item) ? sp.item : "";
  const itemById = new Map(items.map((i) => [i.id, i]));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={[formatLongDate(new Date()), current?.name].filter(Boolean).join(" · ")}
        title={t("waste.title")}
        description={t("waste.description")}
      />
      <StockTabs ws={here} />
      {failed ? <Alert tone="danger">{t("loadError")}</Alert> : null}

      {items.length === 0 ? (
        <EmptyState icon={Trash2} title={t("items.noneTitle")} body={t("waste.noItems")} />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>{t("waste.record")}</CardTitle>
          </CardHeader>
          <CardContent>
            <QuickWaste
              orgSlug={ws.organisation.slug}
              items={items.map((i) => ({
                id: i.id,
                name: i.name,
                unit: i.unit,
                on_hand: i.on_hand,
              }))}
              often={oftenWasted(lately ?? []).filter((id) => itemById.has(id))}
              preselect={preselect}
            />
          </CardContent>
        </Card>
      )}

      {current && manager ? (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
            <CardTitle>{t("waste.weekTitle", { date: formatDate(week) })}</CardTitle>
            <nav aria-label={t("waste.weekNav")} className="flex gap-2">
              <Link
                href={`${base}/waste?week=${addDays(week, -7)}`}
                className="text-sm font-semibold underline"
              >
                {t("waste.prevWeek")}
              </Link>
              {week < thisWeek ? (
                <Link
                  href={`${base}/waste?week=${addDays(week, 7)}`}
                  className="text-sm font-semibold underline"
                >
                  {t("waste.nextWeek")}
                </Link>
              ) : null}
            </nav>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {weekFailed ? (
              <Alert tone="danger">{t("loadError")}</Alert>
            ) : (
              <>
                <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                  <div>
                    <dt className="text-muted-foreground text-xs">{t("waste.weekCost")}</dt>
                    <dd className="text-xl font-semibold tabular-nums">
                      {formatPence(totals.valuePence)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground text-xs">{t("waste.prevCost")}</dt>
                    <dd className="text-xl font-semibold tabular-nums">
                      {formatPence(totals.prevValuePence)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground text-xs">{t("waste.records")}</dt>
                    <dd className="text-xl font-semibold tabular-nums">{totals.records}</dd>
                  </div>
                </dl>
                {top.length ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <caption className="text-muted-foreground mb-2 text-left text-xs">
                        {t("waste.topCaption")}
                      </caption>
                      <thead>
                        <tr className="text-muted-foreground text-left text-xs">
                          <th scope="col" className="py-2 pr-3 font-medium">
                            {t("waste.item")}
                          </th>
                          <th scope="col" className="py-2 pr-3 text-right font-medium">
                            {t("waste.amount")}
                          </th>
                          <th scope="col" className="py-2 text-right font-medium">
                            {t("waste.cost")}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-border divide-y">
                        {top.map((r) => {
                          const item = itemById.get(r.item_id);
                          const qty = Number(r.quantity);
                          return (
                            <tr key={r.item_id}>
                              <th scope="row" className="py-2 pr-3 text-left font-semibold">
                                {item?.name ?? t("waste.archivedItem")}
                                <span className="text-muted-foreground block text-xs font-normal">
                                  {t("waste.timesRecorded", { count: r.records })}
                                </span>
                              </th>
                              <td className="py-2 pr-3 text-right tabular-nums">
                                {formatQuantity(qty)}
                                {item
                                  ? ` ${qty === 1 ? t(`unitsOne.${item.unit}`) : t(`units.${item.unit}`)}`
                                  : ""}
                              </td>
                              <td className="py-2 text-right font-semibold tabular-nums">
                                {formatPence(Number(r.value_pence))}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-muted-foreground text-sm">{t("waste.weekNone")}</p>
                )}
                <p className="text-muted-foreground text-xs">{t("waste.costNote")}</p>
              </>
            )}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("waste.recent")}</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {recent?.length ? (
            <ul className="divide-border divide-y">
              {recent.map((m) => {
                const item = itemById.get(m.item_id);
                return (
                  <li key={m.id} className="flex items-start gap-3 px-4 py-3 sm:px-6">
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      {item ? (
                        <Link
                          href={`${base}/items/${item.id}`}
                          className="font-semibold hover:underline"
                        >
                          {item.name}
                        </Link>
                      ) : (
                        <span className="font-semibold">{t("waste.archivedItem")}</span>
                      )}
                      <span className="text-sm">
                        {m.reason ? t(`wasteReasons.${m.reason}`) : null}
                        {m.note ? ` · ${m.note}` : ""}
                      </span>
                      <span className="text-muted-foreground text-xs">
                        {[formatDateTime(m.occurred_at), displayName(people, m.recorded_by)]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                    <span className="font-semibold tabular-nums">
                      {formatQuantity(Math.abs(Number(m.quantity_change)))}
                      {item ? ` ${t(`units.${item.unit}`)}` : ""}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-muted-foreground px-6 pb-6 text-sm">{t("waste.none")}</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
