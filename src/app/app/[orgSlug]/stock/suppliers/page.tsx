import { DepartmentLimitPage } from "@/components/department-limit";
import { stockAccess } from "@/modules/stock/data";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ChevronRight, Plus, Truck } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { formatLongDate } from "@/core/time";
import { StockTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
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
        kicker={formatLongDate(new Date())}
        title={t("title")}
        description={t("description")}
        actions={
          <Button asChild>
            <Link href={`${base}/suppliers/new`}>
              <Plus aria-hidden />
              {t("new")}
            </Link>
          </Button>
        }
      />
      <StockTabs ws={ws} />
      {error ? <Alert tone="danger">{tt("loadError")}</Alert> : null}
      {!suppliers?.length ? (
        <EmptyState
          icon={Truck}
          title={t("noneTitle")}
          body={t("noneBody")}
          action={
            <Button asChild>
              <Link href={`${base}/suppliers/new`}>
                <Plus aria-hidden />
                {t("new")}
              </Link>
            </Button>
          }
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-border divide-y">
              {suppliers.map((s) => (
                <li key={s.id}>
                  <Link
                    href={`${base}/suppliers/${s.id}`}
                    className="hover:bg-surface-muted flex items-center gap-3 px-4 py-3 sm:px-6"
                  >
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="truncate font-semibold">{s.name}</span>
                      <span className="text-muted-foreground text-xs">
                        {[s.contact_name, s.phone, s.email, s.order_days]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                    {s.archived_at ? <Badge>{t("archived")}</Badge> : null}
                    <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
