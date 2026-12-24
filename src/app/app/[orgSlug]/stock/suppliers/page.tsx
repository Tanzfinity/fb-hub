import { DepartmentLimitPage } from "@/components/department-limit";
import { stockAccess } from "@/modules/stock/data";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ListRow } from "@/components/ui/list-row";
import { ListRows } from "../../_hubs/list-rows";
import { PageHeader } from "@/components/app-shell/page-header";
import { StockTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("stock.suppliers");
  return { title: t("title") };
}

export default async function SuppliersPage({
  params,
}: PageProps<"/app/[orgSlug]/stock/suppliers">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "stock");
  requirePermission(ws, "stock.manage");
  const t = await getTranslations("stock.suppliers");
  const tt = await getTranslations("stock");
  const base = `/app/${ws.organisation.slug}/stock`;
  const { limit } = await stockAccess(ws, null);
  if (limit)
    return (
      <DepartmentLimitPage
        back={{ href: base, label: tt("title") }}
        title={t("title")}
        area="stock"
        failed={limit.failed}
      />
    );
  const supabase = await createClient();
  const { data: suppliers, error } = await supabase
    .from("suppliers")
    .select("id, name, contact_name, phone, email, order_days, archived_at")
    .eq("organisation_id", ws.organisation.id)
    .order("archived_at", { nullsFirst: true })
    .order("name")
    .limit(500);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <Button asChild>
            <Link href={`${base}/suppliers/new`}>{t("new")}</Link>
          </Button>
        }
      />
      <StockTabs ws={ws} />
      {error ? <Alert tone="danger">{tt("loadError")}</Alert> : null}
      {error ? null : (
        <ListRows tone="peach" title={t("title")} count={suppliers?.length ?? 0}>
          {suppliers?.length ? null : <EmptyState title={t("noneTitle")} body={t("noneBody")} />}
          {(suppliers ?? []).map((s) => (
            <ListRow
              key={s.id}
              href={`${base}/suppliers/${s.id}`}
              fullTitle
              title={s.name}
              meta={[s.contact_name, s.phone, s.email, s.order_days].filter(Boolean).join(" · ")}
              trailing={
                s.archived_at ? <span className="shrink-0 font-bold">{t("archived")}</span> : null
              }
            />
          ))}
        </ListRows>
      )}
    </div>
  );
}
