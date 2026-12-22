import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Truck } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { AllergenTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Textarea } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { addSupplier, archiveSupplier } from "@/modules/allergens/actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("allergens");
  return { title: t("suppliers.title") };
}

export default async function AllergenSuppliersPage({
  params,
}: PageProps<"/app/[orgSlug]/allergens/suppliers">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "allergens");
  const canManage = can(ws, "allergens.manage");
  if (!canManage && !can(ws, "allergens.approve")) notFound();
  const t = await getTranslations("allergens");

  const supabase = await createClient();
  const { data: suppliers, error } = await supabase
    .from("allergen_suppliers")
    .select("id, name, contact, notes")
    .eq("organisation_id", ws.organisation.id)
    .is("archived_at", null)
    .order("name");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={t("title")}
        title={t("suppliers.title")}
        description={t("suppliers.description")}
      />
      <AllergenTabs ws={ws} />

      <Card>
        <CardContent className="pt-3 sm:pt-3">
          {error ? (
            <Alert tone="danger">{t("detailsLoadFailed")}</Alert>
          ) : (suppliers ?? []).length ? (
            <ul className="divide-border flex flex-col divide-y">
              {(suppliers ?? []).map((s) => (
                <li key={s.id} className="flex items-start gap-3 py-3">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-semibold">{s.name}</span>
                    {s.contact ? (
                      <span className="text-muted-foreground text-sm">{s.contact}</span>
                    ) : null}
                    {s.notes ? (
                      <span className="text-muted-foreground text-sm">{s.notes}</span>
                    ) : null}
                  </span>
                  {canManage ? (
                    <ActionForm action={archiveSupplier} className="gap-0">
                      <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
                      <input type="hidden" name="supplierId" value={s.id} />
                      <SubmitButton
                        variant="ghost"
                        size="sm"
                        aria-label={t("suppliers.archiveNamed", { name: s.name })}
                      >
                        {t("suppliers.archive")}
                      </SubmitButton>
                    </ActionForm>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={Truck} title={t("suppliers.empty")} />
          )}
        </CardContent>
      </Card>

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("suppliers.addHeading")}</CardTitle>
            <CardDescription>{t("suppliers.addDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={addSupplier}>
              <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
              <Field id="supplier-name" label={t("fields.name")}>
                <Input name="name" required minLength={2} maxLength={120} />
              </Field>
              <Field
                id="supplier-contact"
                label={t("fields.contact")}
                optionalLabel={t("optional")}
              >
                <Input name="contact" maxLength={200} />
              </Field>
              <Field id="supplier-notes" label={t("fields.notes")} optionalLabel={t("optional")}>
                <Textarea name="notes" maxLength={1000} rows={2} />
              </Field>
              <SubmitButton className="self-start">{t("suppliers.add")}</SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
