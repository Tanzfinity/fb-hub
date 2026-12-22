import { DepartmentLimitPage } from "@/components/department-limit";
import { stockAccess } from "@/modules/stock/data";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { uuidSchema } from "@/core/schemas";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { setSupplierArchived } from "@/modules/stock/actions";
import { SupplierForm } from "@/modules/stock/components/supplier-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("stock.suppliers");
  return { title: t("title") };
}

export default async function SupplierPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/stock/suppliers/[supplierId]">) {
  const { orgSlug, supplierId } = await params;
  const { saved } = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "stock");
  requirePermission(ws, "stock.manage");
  if (!uuidSchema.safeParse(supplierId).success) notFound();
  const t = await getTranslations("stock.suppliers");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/stock`;
  const { limit } = await stockAccess(ws, null);
  if (limit)
    return (
      <DepartmentLimitPage
        back={{ href: `/app/${ws.organisation.slug}/stock/suppliers`, label: t("title") }}
        title={t("title")}
        area="stock"
        failed={limit.failed}
      />
    );
  const supabase = await createClient();
  const [{ data: supplier }, { data: items }, { data: locations }] = await Promise.all([
    supabase
      .from("suppliers")
      .select("id, name, contact_name, phone, email, account_ref, order_days, notes, archived_at")
      .eq("id", supplierId)
      .eq("organisation_id", ws.organisation.id)
      .maybeSingle(),
    supabase
      .from("st_items")
      .select("id, name, location_id")
      .eq("organisation_id", ws.organisation.id)
      .eq("supplier_id", supplierId)
      .is("archived_at", null)
      .order("name")
      .limit(500),
    supabase.from("locations").select("id, name").eq("organisation_id", ws.organisation.id),
  ]);
  if (!supplier) notFound();
  const locationName = new Map((locations ?? []).map((l) => [l.id, l.name]));

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader back={{ href: `${base}/suppliers`, label: t("title") }} title={supplier.name} />
      {saved ? <Alert tone="success">{t("saved")}</Alert> : null}
      {supplier.archived_at ? <Badge className="self-start">{t("archived")}</Badge> : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("items", { count: items?.length ?? 0 })}</CardTitle>
        </CardHeader>
        <CardContent>
          {items?.length ? (
            <ul className="flex flex-col gap-1 text-sm">
              {items.map((i) => (
                <li key={i.id} className="flex justify-between gap-3">
                  <Link href={`${base}/items/${i.id}`} className="hover:underline">
                    {i.name}
                  </Link>
                  <span className="text-muted-foreground">{locationName.get(i.location_id)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground text-sm">{t("noItems")}</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("editTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <SupplierForm orgSlug={slug} values={supplier} />
          <ActionForm action={setSupplierArchived}>
            <input type="hidden" name="orgSlug" value={slug} />
            <input type="hidden" name="supplierId" value={supplier.id} />
            <input type="hidden" name="archived" value={supplier.archived_at ? "0" : "1"} />
            <p className="text-muted-foreground text-sm">
              {supplier.archived_at ? t("restoreHint") : t("archiveHint")}
            </p>
            <SubmitButton size="sm" variant="secondary" className="self-start">
              {supplier.archived_at ? t("restore") : t("archive")}
            </SubmitButton>
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
