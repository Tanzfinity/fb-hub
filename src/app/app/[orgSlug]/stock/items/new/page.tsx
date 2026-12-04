import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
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
  const supabase = await createClient();
  const [{ current, properties }, { data: suppliers }] = await Promise.all([
    getCurrentProperty(ws),
    supabase
      .from("st_suppliers")
      .select("id, name, archived_at")
      .eq("organisation_id", ws.organisation.id)
      .is("archived_at", null)
      .order("name"),
  ]);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={{ href: base, label: t("title") }}
        title={t("items.new")}
        description={t("items.newHint")}
      />
      <Card>
        <CardContent className="pt-6">
          <ItemForm
            orgSlug={ws.organisation.slug}
            properties={properties}
            suppliers={suppliers ?? []}
            values={{
              id: null,
              location_id: current?.id ?? null,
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
        </CardContent>
      </Card>
    </div>
  );
}
