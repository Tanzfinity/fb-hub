import { DepartmentLimitPage } from "@/components/department-limit";
import { stockAccess } from "@/modules/stock/data";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { SupplierForm } from "@/modules/stock/components/supplier-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("stock.suppliers");
  return { title: t("new") };
}

export default async function NewSupplierPage({
  params,
}: PageProps<"/app/[orgSlug]/stock/suppliers/new">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "stock");
  requirePermission(ws, "stock.manage");
  const t = await getTranslations("stock.suppliers");
  const { limit } = await stockAccess(ws, null);
  if (limit)
    return (
      <DepartmentLimitPage
        back={{ href: `/app/${ws.organisation.slug}/stock/suppliers`, label: t("title") }}
        title={t("new")}
        area="stock"
        failed={limit.failed}
      />
    );
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${ws.organisation.slug}/stock/suppliers`, label: t("title") }}
        title={t("new")}
      />
      <Card>
        <CardContent className="pt-6">
          <SupplierForm
            orgSlug={ws.organisation.slug}
            values={{
              id: null,
              name: "",
              contact_name: null,
              phone: null,
              email: null,
              account_ref: null,
              order_days: null,
              notes: null,
            }}
          />
        </CardContent>
      </Card>
    </div>
  );
}
