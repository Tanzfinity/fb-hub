import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Truck } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { StockTabs } from "@/components/app-shell/section-tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime, formatLongDate } from "@/core/time";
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
}: PageProps<"/app/[orgSlug]/stock/deliveries">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "stock");
  const t = await getTranslations("stock");
  const supabase = await createClient();
  const { current } = await getCurrentProperty(ws);
  const [{ items, suppliers, manager, here, failed }, { data: recent }, people] = await Promise.all(
    [
      loadStock(ws, supabase, { locationId: current?.id ?? null }),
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
      listPeople(ws),
    ],
  );
  const itemById = new Map(items.map((i) => [i.id, i]));
  const supplierName = new Map(suppliers.map((s) => [s.id, s.name]));

  // One card per delivery (lines booked together share a batch).
  const batches = new Map<string, DeliveryRow[]>();
  for (const row of (recent ?? []) as DeliveryRow[]) {
    const key = row.batch_id ?? row.id;
    batches.set(key, [...(batches.get(key) ?? []), row]);
  }
  const deliveries = [...batches.values()].slice(0, 20);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={[formatLongDate(new Date()), current?.name].filter(Boolean).join(" · ")}
        title={t("deliveries.title")}
        description={t("deliveries.description")}
      />
      <StockTabs ws={here} />
      {failed ? <Alert tone="danger">{t("loadError")}</Alert> : null}

      {!current || items.length === 0 ? (
        <EmptyState icon={Truck} title={t("items.noneTitle")} body={t("deliveries.noItems")} />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>{t("deliveries.book")}</CardTitle>
          </CardHeader>
          <CardContent>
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
            />
          </CardContent>
        </Card>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t("deliveries.recent")}</h2>
        {deliveries.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("deliveries.none")}</p>
        ) : (
          deliveries.map((rows) => {
            const first = rows[0];
            return (
              <Card key={first.batch_id ?? first.id}>
                <CardContent className="flex flex-col gap-2 pt-5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-semibold">
                      {(first.supplier_id && supplierName.get(first.supplier_id)) ||
                        t("deliveries.noSupplier")}
                      {first.reference ? (
                        <span className="text-muted-foreground font-normal">
                          {" "}
                          · {first.reference}
                        </span>
                      ) : null}
                    </span>
                    <span className="text-muted-foreground text-xs">
                      {[formatDateTime(first.occurred_at), displayName(people, first.recorded_by)]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </div>
                  <ul className="text-sm">
                    {rows.map((r) => {
                      const item = itemById.get(r.item_id);
                      return (
                        <li key={r.id} className="flex justify-between gap-3">
                          <span>{item?.name ?? t("waste.archivedItem")}</span>
                          <span className="tabular-nums">
                            {formatQuantity(Number(r.quantity_change))}
                            {item ? ` ${t(`units.${item.unit}`)}` : ""}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </CardContent>
              </Card>
            );
          })
        )}
      </section>
    </div>
  );
}
