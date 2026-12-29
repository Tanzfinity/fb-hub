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
import { displayName, listPeople } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
import { DeliveryForm } from "@/modules/stock/components/delivery-form";
import { formatQuantity } from "@/modules/stock/constants";
import { loadStock } from "@/modules/stock/data";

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
  const adding = (await searchParams).new === "delivery";
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "stock");
  const t = await getTranslations("stock");
  const supabase = await createClient();
  const { current } = await getCurrentProperty(ws);
  const [{ items, suppliers, manager, here, failed }, { data: recent }, people] = await Promise.all(
    [
      loadStock(ws, supabase, { locationId: current?.id ?? null }),
      loaded(
        current
          ? supabase
              .from("st_movements")
              .select(
                "id, item_id, quantity_change, supplier_id, reference, batch_id, recorded_by, occurred_at",
              )
              .eq("organisation_id", ws.organisation.id)
              .eq("location_id", current.id)
              .eq("kind", "delivery")
              .order("occurred_at", { ascending: false })
              .order("id")
              .limit(150)
          : Promise.resolve({ data: [] as DeliveryRow[] }),
      ),
      listPeople(ws),
    ],
  );
  const itemById = new Map(items.map((i) => [i.id, i]));
  const supplierName = new Map(suppliers.map((s) => [s.id, s.name]));

  // One row per delivery (lines booked together share a batch).
  const batches = new Map<string, DeliveryRow[]>();
  for (const row of (recent ?? []) as DeliveryRow[]) {
    const key = row.batch_id ?? row.id;
    batches.set(key, [...(batches.get(key) ?? []), row]);
  }
  const base = `/app/${ws.organisation.slug}/stock/deliveries`;
  const canBook = Boolean(current) && items.length > 0;
  const deliveries = [...batches.values()].slice(0, 20);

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
      {failed ? <Alert tone="danger">{t("loadError")}</Alert> : null}

      {!canBook && !failed ? (
        <EmptyState title={t("items.noneTitle")} body={t("deliveries.noItems")} />
      ) : null}
      {current && canBook && adding ? (
        <TintBox
          heading="h2"
          id="new-delivery"
          tone="mauve"
          title={t("deliveries.book")}
          className="scroll-mt-24"
        >
          <BoxBody>
            <DeliveryForm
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

      <ListRows tone="peach" title={t("deliveries.recent")} count={deliveries.length}>
        {deliveries.length === 0 ? <EmptyState title={t("deliveries.none")} /> : null}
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
