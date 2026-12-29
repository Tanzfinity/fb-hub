import { DepartmentLimitPage } from "@/components/department-limit";
import { stockAccess } from "@/modules/stock/data";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { TintBox } from "@/components/ui/tint-box";
import { BoxBody } from "@/components/ui/open-row";
import { PageHeader } from "@/components/app-shell/page-header";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { ItemForm } from "@/modules/stock/components/item-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("stock");
  return { title: t("items.new") };
}

export default async function NewStockItemPage({
  params,
}: PageProps<"/app/[orgSlug]/stock/items/new">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "stock");
  requirePermission(ws, "stock.manage");
  const t = await getTranslations("stock");
  const base = `/app/${ws.organisation.slug}/stock`;
  const { limit, limits } = await stockAccess(ws, null);
  if (limit)
    return (
      <DepartmentLimitPage
        back={{ href: base, label: t("title") }}
        title={t("items.new")}
        area="stock"
        failed={limit.failed}
      />
    );
  const supabase = await createClient();
  const [{ current, properties }, { data: suppliers }] = await Promise.all([
    getCurrentProperty(ws),
    loaded(
      supabase
        .from("suppliers")
        .select("id, name, archived_at")
        .eq("organisation_id", ws.organisation.id)
        .is("archived_at", null)
        .order("name"),
    ),
  ]);

  // Only the properties where this person runs stock.
  const mine = properties.filter((p) => limits.covers("stock", p.id));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: base, label: t("title") }}
        title={t("items.new")}
        description={t("items.newHint")}
      />
      <TintBox heading="h2" tone="peach" title={t("items.details")}>
        <BoxBody className="[&>form]:max-w-3xl">
          <ItemForm
            orgSlug={ws.organisation.slug}
            properties={mine}
            suppliers={suppliers ?? []}
            values={{
              id: null,
              location_id: mine.find((p) => p.id === current?.id)?.id ?? mine[0]?.id ?? null,
              name: "",
              category: "food",
              unit: "each",
              storage_area: null,
              supplier_id: null,
              supplier_code: null,
              unit_cost_pence: 0,
              par_level: null,
              reorder_level: null,
            }}
          />
        </BoxBody>
      </TintBox>
    </div>
  );
}
