import { monthView, monthWords } from "@/core/month-view";
import { MonthSteps } from "@/components/app-shell/month-steps";
import { fetchRecent } from "@/lib/supabase/fetch-all";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { TintBox } from "@/components/ui/tint-box";
import { BoxBody } from "@/components/ui/open-row";
import { ListRow } from "@/components/ui/list-row";
import { TableScroll } from "@/components/ui/table-scroll";
import { ListRows } from "../../_hubs/list-rows";
import { PageHeader } from "@/components/app-shell/page-header";
import { StockTabs } from "@/components/app-shell/section-tabs";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { formatPence } from "@/core/money";
import { displayName, listPeople, listPeopleEver } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { addDays, formatDate, formatDateTime, isoDateDaysAgo, londonToday } from "@/core/time";
import { QuickWaste } from "@/modules/stock/components/quick-waste";
import { GIVEN_REASONS, formatQuantity, isGiven } from "@/modules/stock/constants";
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
  const tc = await getTranslations("common");
  const months = monthView({
    month: sp.month,
    since: ws.organisation.created_at,
    path: `/app/${ws.organisation.slug}/stock/waste`,
  });
  const { month } = months;
  const thisWeek = mondayOf(londonToday())!;
  const askedWeek = typeof sp.week === "string" ? mondayOf(sp.week) : null;
  const week = askedWeek && askedWeek <= thisWeek ? askedWeek : thisWeek;
  const [{ items, failed }, { data: recent }, people, { data: lately }, weekResult] =
    await Promise.all([
      loadStock(ws, supabase, { locationId: current?.id ?? null }),
      loaded(
        current
          ? fetchRecent(month ? null : 30, (a, b) => {
              const q = supabase
                .from("st_movements")
                .select("id, item_id, quantity_change, reason, note, recorded_by, occurred_at")
                .eq("organisation_id", ws.organisation.id)
                .eq("location_id", current.id)
                .eq("kind", "waste");
              return (month ? q.gte("occurred_at", month.from).lt("occurred_at", month.to) : q)
                .order("occurred_at", { ascending: false })
                .order("id")
                .range(a, b);
            })
          : Promise.resolve({ data: [] }),
      ),
      month ? listPeopleEver(ws) : listPeople(ws),
      // The last four weeks of waste here, for the often-wasted buttons (no costs).
      loaded(
        current
          ? fetchAll<{ item_id: string; occurred_at: string }>((from, to) =>
              supabase
                .from("st_movements")
                .select("item_id, occurred_at")
                .eq("organisation_id", ws.organisation.id)
                .eq("location_id", current.id)
                .eq("kind", "waste")
                .not("reason", "in", `(${GIVEN_REASONS.join(",")})`)
                .gte("occurred_at", `${isoDateDaysAgo(28)}T00:00:00Z`)
                .order("occurred_at", { ascending: false })
                .order("id")
                .range(from, to),
            )
          : Promise.resolve({ data: [] as { item_id: string; occurred_at: string }[] }),
      ),
      current && manager
        ? supabase.rpc("st_waste_week", {
            p_organisation_id: ws.organisation.id,
            p_location_id: current.id,
            p_week_start: week,
          })
        : Promise.resolve(null),
    ]);
  const wasted = (recent ?? []).filter((m) => !isGiven(m.reason));
  const given = (recent ?? []).filter((m) => isGiven(m.reason));
  const weekRows = (weekResult?.data ?? []) as WasteWeekRow[];
  const weekFailed = Boolean(weekResult?.error);
  const top = topWaste(weekRows);
  const totals = wasteWeekTotals(weekRows);
  const preselect =
    typeof sp.item === "string" && items.some((i) => i.id === sp.item) ? sp.item : "";
  const itemById = new Map(items.map((i) => [i.id, i]));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("waste.title")} description={t("waste.description")} />
      <StockTabs ws={here} />
      {failed ? <Alert tone="danger">{t("loadError")}</Alert> : null}

      {items.length === 0 ? (
        <EmptyState title={t("items.noneTitle")} body={t("waste.noItems")} />
      ) : (
        <TintBox heading="h2" tone="peach" title={t("waste.record")}>
          <BoxBody>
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
          </BoxBody>
        </TintBox>
      )}

      {current && manager ? (
        <TintBox
          heading="h2"
          tone="mauve"
          title={t("waste.weekTitle", { date: formatDate(week) })}
          description={
            weekFailed ? undefined : (
              <span className="flex flex-wrap gap-x-8 gap-y-1">
                {[
                  [t("waste.weekCost"), formatPence(totals.valuePence)],
                  [t("waste.prevCost"), formatPence(totals.prevValuePence)],
                  [t("waste.records"), totals.records],
                ].map(([label, value]) => (
                  <span key={label}>
                    {label} <span className="text-foreground font-bold tabular-nums">{value}</span>
                  </span>
                ))}
              </span>
            )
          }
          action={
            <nav aria-label={t("waste.weekNav")} className="flex gap-5">
              <Link
                href={`${base}/waste?week=${addDays(week, -7)}`}
                className="inline-flex min-h-11 items-center underline underline-offset-4"
              >
                {t("waste.prevWeek")}
              </Link>
              {week < thisWeek ? (
                <Link
                  href={`${base}/waste?week=${addDays(week, 7)}`}
                  className="inline-flex min-h-11 items-center underline underline-offset-4"
                >
                  {t("waste.nextWeek")}
                </Link>
              ) : null}
            </nav>
          }
        >
          <BoxBody>
            {weekFailed ? (
              <Alert tone="danger">{t("loadError")}</Alert>
            ) : (
              <>
                {top.length ? (
                  <TableScroll label={t("waste.topCaption")}>
                    <table className="w-full">
                      <caption className="text-muted-foreground mb-1 text-left text-sm">
                        {t("waste.topCaption")}
                      </caption>
                      <thead>
                        <tr className="text-muted-foreground text-left text-sm">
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
                                <span className="text-muted-foreground block text-sm font-normal">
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
                  </TableScroll>
                ) : (
                  <p className="text-muted-foreground text-sm">{t("waste.weekNone")}</p>
                )}
                <p className="text-muted-foreground text-sm">{t("waste.costNote")}</p>
              </>
            )}
          </BoxBody>
        </TintBox>
      ) : null}

      <MonthSteps view={months} />
      {[
        {
          key: "waste",
          title: month ? monthWords(month.first) : t("waste.recent"),
          rows: wasted,
        },
        { key: "given", title: t("waste.given"), rows: given },
      ].map((list) =>
        list.key === "given" && !list.rows.length ? null : (
          <ListRows key={list.key} tone="cream" title={list.title} count={list.rows.length}>
            {list.rows.length ? null : (
              <EmptyState title={month ? tc("months.none") : t("waste.none")} />
            )}
            {list.rows.map((m) => {
              const item = itemById.get(m.item_id);
              return (
                <ListRow
                  key={m.id}
                  href={item ? `${base}/items/${item.id}` : undefined}
                  fullTitle
                  title={item?.name ?? t("waste.archivedItem")}
                  meta={[
                    m.reason ? t(`wasteReasons.${m.reason}`) : null,
                    m.note,
                    formatDateTime(m.occurred_at),
                    displayName(people, m.recorded_by),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  trailing={
                    <span className="shrink-0 font-bold tabular-nums">
                      {formatQuantity(Math.abs(Number(m.quantity_change)))}
                      {item ? ` ${t(`units.${item.unit}`)}` : ""}
                    </span>
                  }
                />
              );
            })}
          </ListRows>
        ),
      )}
    </div>
  );
}
