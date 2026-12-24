import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { ListRows } from "../../_hubs/list-rows";
import { TintBox } from "@/components/ui/tint-box";
import { BoxBody } from "@/components/ui/open-row";
import { PageHeader } from "@/components/app-shell/page-header";
import { AllergenTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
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
  searchParams,
}: PageProps<"/app/[orgSlug]/allergens/suppliers">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "allergens");
  const canManage = can(ws, "allergens.manage");
  if (!canManage && !can(ws, "allergens.approve")) notFound();
  const [t, tc] = await Promise.all([getTranslations("allergens"), getTranslations("common")]);
  const base = `/app/${ws.organisation.slug}/allergens/suppliers`;
  const adding = canManage && sp.new === "supplier";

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
        title={t("suppliers.title")}
        description={t("suppliers.description")}
        actions={
          canManage && !adding ? (
            <Button asChild>
              <Link href={`${base}?new=supplier#new-supplier`}>{t("suppliers.addHeading")}</Link>
            </Button>
          ) : undefined
        }
      />
      <AllergenTabs ws={ws} />

      {adding ? (
        <TintBox
          heading="h2"
          id="new-supplier"
          title={t("suppliers.addHeading")}
          description={t("suppliers.addDescription")}
          tone="peach"
          className="scroll-mt-24"
        >
          <BoxBody>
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
              <div className="flex flex-wrap gap-2">
                <SubmitButton size="md">{t("suppliers.add")}</SubmitButton>
                <Button asChild variant="secondary">
                  <Link href={base}>{tc("cancel")}</Link>
                </Button>
              </div>
            </ActionForm>
          </BoxBody>
        </TintBox>
      ) : null}

      {error ? (
        <Alert tone="danger">{t("detailsLoadFailed")}</Alert>
      ) : (
        <ListRows title={t("suppliers.title")} count={(suppliers ?? []).length}>
          {(suppliers ?? []).length ? null : <EmptyState title={t("suppliers.empty")} />}
          {(suppliers ?? []).map((s) => (
            <li key={s.id} className="flex min-h-14 items-center gap-3 px-5 py-2">
              <span className="flex min-w-0 flex-1 flex-col break-words">
                <span className="font-semibold">{s.name}</span>
                {s.contact || s.notes ? (
                  <span className="text-muted-foreground text-sm">
                    {[s.contact, s.notes].filter(Boolean).join(" · ")}
                  </span>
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
        </ListRows>
      )}
    </div>
  );
}
