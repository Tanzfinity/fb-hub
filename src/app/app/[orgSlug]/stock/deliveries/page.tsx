import { monthView, monthWords } from "@/core/month-view";
import { MonthSteps } from "@/components/app-shell/month-steps";
import { fetchRecent } from "@/lib/supabase/fetch-all";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { TintBox } from "@/components/ui/tint-box";
import { BoxBody } from "@/components/ui/open-row";
import { ListRow } from "@/components/ui/list-row";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { ListRows } from "../../_hubs/list-rows";
import { PageHeader } from "@/components/app-shell/page-header";
import { StockTabs } from "@/components/app-shell/section-tabs";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { displayName, listPeople, listPeopleEver } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime, londonToday } from "@/core/time";
import { DeliveryForm, type OrderToBook } from "@/modules/stock/components/delivery-form";
import { OpenOrders } from "@/modules/stock/components/open-orders";
import { formatQuantity } from "@/modules/stock/constants";
import { priceFor } from "@/modules/stock/cost";
import { loadOpenOrders, loadStock } from "@/modules/stock/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("stock");
  return { title: t("deliveries.title") };
}

type DeliveryRow = {
  id: string;
  item_id: string;
  quantity_change: number;
  supplier_id: string | null;
  reference: string | null;
  batch_id: string | null;
  recorded_by: string | null;
  occurred_at: string;
};

export default async function StockDeliveriesPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/stock/deliveries">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const adding = sp.new === "delivery";
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "stock");
  const t = await getTranslations("stock");
  const tc = await getTranslations("common");
  const base = `/app/${ws.organisation.slug}/stock/deliveries`;
  const months = monthView({
    month: sp.month,
    since: ws.organisation.created_at,
    path: base,
  });
  const { month } = months;
  const supabase = await createClient();
  const { current } = await getCurrentProperty(ws);
  const [{ items, suppliers, manager, here, failed }, { data: recent }, people, open] =
    await Promise.all([
      loadStock(ws, supabase, { locationId: current?.id ?? null }),
      loaded(
        current
          ? fetchRecent(month ? null : 150, (a, b) => {
              const q = supabase
                .from("st_movements")
                .select(
                  "id, item_id, quantity_change, supplier_id, reference, batch_id, recorded_by, occurred_at",
                )
                .eq("organisation_id", ws.organisation.id)
                .eq("location_id", current.id)
                .eq("kind", "delivery");
              return (month ? q.gte("occurred_at", month.from).lt("occurred_at", month.to) : q)
                .order("occurred_at", { ascending: false })
                .order("id")
                .range(a, b);
            })
          : Promise.resolve({ data: [] as DeliveryRow[] }),
      ),
      month ? listPeopleEver(ws) : listPeople(ws),
      current ? loadOpenOrders(ws, supabase, current.id) : { orders: [], failed: false },
    ]);
  const itemById = new Map(items.map((i) => [i.id, i]));
  const supplierName = new Map(suppliers.map((s) => [s.id, s.name]));

  // One row per delivery (lines booked together share a batch).
  const batches = new Map<string, DeliveryRow[]>();
  for (const row of (recent ?? []) as DeliveryRow[]) {
    const key = row.batch_id ?? row.id;
    batches.set(key, [...(batches.get(key) ?? []), row]);
  }
  const canBook = Boolean(current) && items.length > 0;
  const order = adding ? open.orders.find((o) => o.id === sp.order) : undefined;
  const booking: OrderToBook | undefined = order && {
    id: order.id,
    supplierId: order.supplier_id,
    lines: order.lines
      .filter((l) => l.to_come > 0 && itemById.has(l.item_id))
      .map((l) => {
        const paid = l.unit_cost_exact === undefined ? null : priceFor(l.unit_cost_exact);
        return {
          itemId: l.item_id,
          quantity: String(l.to_come),
          cost: paid?.price ?? "",
          costPer: paid?.per ?? "1",
        };
      }),
  };
  const deliveries = [...batches.values()].slice(0, month ? undefined : 20);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("deliveries.title")}
        description={t("deliveries.description")}
        actions={
          canBook && !adding ? (
            <Button asChild>
              <Link href={`${base}?new=delivery#new-delivery`}>{t("quick.delivery")}</Link>
            </Button>
          ) : null
        }
      />
      <StockTabs ws={here} />
      {failed || open.failed ? <Alert tone="danger">{t("loadError")}</Alert> : null}

      {!canBook && !failed ? (
        <EmptyState title={t("items.noneTitle")} body={t("deliveries.noItems")} />
      ) : null}
      {adding && typeof sp.order === "string" && !order && !open.failed ? (
        <Alert tone="warning">{t("order.open.gone")}</Alert>
      ) : null}
      {current && canBook && adding ? (
        <TintBox
          heading="h2"
          id="new-delivery"
          tone="mauve"
          title={
            order ? t("order.open.bookTitle", { supplier: order.supplier }) : t("deliveries.book")
          }
          className="scroll-mt-24"
        >
          <BoxBody>
            <DeliveryForm
              key={order?.id}
              order={booking}
              orgSlug={ws.organisation.slug}
              locationId={current.id}
              manager={manager}
              suppliers={suppliers.filter((s) => !s.archived_at)}
              items={items.map((i) => ({
                id: i.id,
                name: i.name,
                unit: i.unit,
                supplier_id: i.supplier_id,
                unit_cost_pence: i.unit_cost_pence,
              }))}
              cancelHref={base}
            />
          </BoxBody>
        </TintBox>
      ) : null}

      {canBook && !adding ? (
        <OpenOrders
          orders={open.orders}
          base={`/app/${ws.organisation.slug}/stock`}
          orgSlug={ws.organisation.slug}
          manager={manager}
          today={londonToday()}
        />
      ) : null}
      <MonthSteps view={months} />
      <ListRows
        tone="peach"
        title={month ? monthWords(month.first) : t("deliveries.recent")}
        count={deliveries.length}
      >
        {deliveries.length === 0 ? (
          <EmptyState title={month ? tc("months.none") : t("deliveries.none")} />
        ) : null}
        {deliveries.map((rows) => {
          const first = rows[0];
          return (
            <ListRow
              key={first.batch_id ?? first.id}
              fullTitle
              title={[
                (first.supplier_id && supplierName.get(first.supplier_id)) ||
                  t("deliveries.noSupplier"),
                first.reference,
              ]
                .filter(Boolean)
                .join(" · ")}
              meta={
                <>
                  <span className="block">
                    {[formatDateTime(first.occurred_at), displayName(people, first.recorded_by)]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  <span className="text-foreground block">
                    {rows
                      .map((r) => {
                        const item = itemById.get(r.item_id);
                        const amount = formatQuantity(Number(r.quantity_change));
                        return `${item?.name ?? t("waste.archivedItem")} ${amount}${item ? ` ${t(`units.${item.unit}`)}` : ""}`;
                      })
                      .join(", ")}
                  </span>
                </>
              }
            />
          );
        })}
      </ListRows>
    </div>
  );
}
