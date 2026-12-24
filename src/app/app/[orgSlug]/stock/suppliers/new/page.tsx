import { DepartmentLimitPage } from "@/components/department-limit";
import { stockAccess } from "@/modules/stock/data";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { TintBox } from "@/components/ui/tint-box";
import { BoxBody } from "@/components/ui/open-row";
import { PageHeader } from "@/components/app-shell/page-header";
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
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${ws.organisation.slug}/stock/suppliers`, label: t("title") }}
        title={t("new")}
      />
      <TintBox heading="h2" tone="peach" title={t("details")}>
        <BoxBody className="[&>form]:max-w-3xl">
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
        </BoxBody>
      </TintBox>
    </div>
  );
}
