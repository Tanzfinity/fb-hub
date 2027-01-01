import { monthView, monthWords } from "@/core/month-view";
import { MonthSteps } from "@/components/app-shell/month-steps";
import { fetchRecent } from "@/lib/supabase/fetch-all";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FoodSafetyTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { ClientIdField } from "@/components/forms/client-id-field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { ListRows } from "@/components/ui/list-row";
import { ActionRow, BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime, londonToday } from "@/core/time";
import { recordDelivery } from "@/modules/food-safety/actions";
import { DeliverySupplierField } from "@/modules/food-safety/components/delivery-supplier-field";
import { OutcomeFields } from "@/modules/food-safety/components/outcome-fields";
import { PhotoField } from "@/modules/food-safety/components/photo-field";
import { PhotoLink } from "@/modules/food-safety/components/photo-link";
import { loadNamesResult, signPhotos } from "@/modules/food-safety/data";
import { formatCelsius } from "@/modules/food-safety/format";
import { loadDeliverySuppliers } from "@/modules/food-safety/suppliers/data";
import { worksAt } from "@/core/property-limits";
import { setupAccess } from "@/modules/food-safety/setup";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("foodSafety");
  return { title: t("deliveries.title") };
}

/** Goods-in checks: record a delivery, and the last 30 at this property. */
export default async function DeliveriesPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/food-safety/deliveries">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "food_safety");
  const t = await getTranslations("foodSafety");
  const { current } = await getCurrentProperty(ws);
  const canRecord = can(ws, "food_safety.record");

  const tc = await getTranslations("common");
  const base = `/app/${ws.organisation.slug}/food-safety/deliveries`;
  const adding = canRecord && Boolean(current) && sp.new === "1";

  const header = (
    <>
      <PageHeader
        title={t("deliveries.title")}
        description={t("deliveries.description")}
        actions={
          canRecord && current && !adding ? (
            <Button asChild>
              <Link href={`${base}?new=1`}>{t("deliveries.addHeading")}</Link>
            </Button>
          ) : undefined
        }
      />
      <FoodSafetyTabs ws={ws} />
    </>
  );
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Alert tone="info">{t("noProperty")}</Alert>
      </div>
    );
  }

  const months = monthView({
    month: sp.month,
    since: ws.organisation.created_at,
    path: base,
  });
  const { month } = months;
  const supabase = await createClient();
  const today = londonToday();
  const [{ data: deliveries, error }, supplierList, canAddSupplier] = await Promise.all([
    fetchRecent(month ? null : 30, (a, b) => {
      const q = supabase
        .from("fs_deliveries")
        .select(
          "id, supplier_name, items, invoice_ref, chilled_temp_c, frozen_temp_c, packaging_ok, dates_ok, outcome, issue, recorded_by, recorded_at, photo_path, supplier_status_at_delivery, unapproved_reason",
        )
        .eq("organisation_id", ws.organisation.id)
        .eq("location_id", current.id);
      return (month ? q.gte("recorded_at", month.from).lt("recorded_at", month.to) : q)
        .order("recorded_at", { ascending: false })
        .order("id")
        .range(a, b);
    }),
    canRecord
      ? loadDeliverySuppliers(supabase, ws.organisation.id)
      : Promise.resolve({ failed: false, suppliers: [] }),
    // A typed name joins the shared list only for people who may change it (food safety or stock).
    canRecord
      ? setupAccess(ws, null).then(
          async (a) =>
            a.allowed || (can(ws, "stock.manage") && (await worksAt(ws, "stock", null)).covered),
        )
      : Promise.resolve(false),
  ]);
  const [{ names, failed: namesFailed }, photos] = await Promise.all([
    loadNamesResult(
      supabase,
      (deliveries ?? []).map((d) => d.recorded_by),
    ),
    signPhotos(
      supabase,
      (deliveries ?? []).map((d) => d.photo_path),
    ),
  ]);
  const signedBy = (id: string | null) =>
    names.get(id ?? "") ?? (id && namesFailed ? t("notLoaded") : null);
  const yesNo = (v: boolean) => (v ? t("deliveries.ok") : t("deliveries.notOk"));

  return (
    <div className="flex flex-col gap-6">
      {header}

      {adding ? (
        <TintBox
          heading="h2"
          tone="mauve"
          title={t("deliveries.addHeading")}
          description={t("deliveries.addDescription", { property: current.name })}
        >
          <BoxBody>
            <ActionForm action={recordDelivery} className="gap-5">
              <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
              <input type="hidden" name="locationId" value={current.id} />
              <ClientIdField />
              <DeliverySupplierField
                suppliers={supplierList.suppliers}
                listFailed={supplierList.failed}
                today={today}
                canAddSupplier={canAddSupplier}
              />
              <Field
                id="delivery-invoice"
                label={t("deliveries.fields.invoice")}
                optionalLabel={t("optional")}
              >
                <Input name="invoiceRef" maxLength={60} />
              </Field>
              <Field
                id="delivery-items"
                label={t("deliveries.fields.items")}
                optionalLabel={t("optional")}
              >
                <Input name="items" maxLength={500} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  id="delivery-chilled"
                  label={t("deliveries.fields.chilled")}
                  optionalLabel={t("optional")}
                >
                  <Input
                    name="chilledTemp"
                    inputMode="decimal"
                    placeholder="°C"
                    className="tabular-nums"
                  />
                </Field>
              </div>
              {(["packagingOk", "datesOk"] as const).map((name) => (
                <fieldset key={name}>
                  <legend className="mb-2 text-sm font-medium">
                    {t(`deliveries.fields.${name}`)}
                  </legend>
                  <div className="flex gap-2">
                    {(["yes", "no"] as const).map((v) => (
                      <label
                        key={v}
                        className="border-input bg-surface has-checked:border-primary has-checked:bg-tint has-focus-visible:outline-ring relative flex min-h-11 cursor-pointer items-center justify-center rounded-md border-[1.5px] px-5 text-sm font-medium has-focus-visible:outline-2"
                      >
                        <input
                          type="radio"
                          name={name}
                          value={v}
                          required
                          defaultChecked={v === "yes"}
                          className="sr-only"
                        />
                        {t(`deliveries.${v}`)}
                      </label>
                    ))}
                  </div>
                </fieldset>
              ))}
              <OutcomeFields />
              <div className="flex flex-col gap-2">
                <span className="text-sm font-medium">
                  {t("photo.label")}
                  <span className="text-muted-foreground ml-1 font-normal">({t("optional")})</span>
                </span>
                <PhotoField orgId={ws.organisation.id} userId={ws.user.id} name="photoPath" />
              </div>
              <SubmitButton className="self-start">{t("deliveries.add")}</SubmitButton>
            </ActionForm>
            <Button asChild variant="secondary" className="self-start">
              <Link href={base}>{tc("cancel")}</Link>
            </Button>
          </BoxBody>
        </TintBox>
      ) : null}

      <MonthSteps view={months} />
      <ListRows
        title={month ? monthWords(month.first) : t("deliveries.recentTitle")}
        count={error ? undefined : (deliveries ?? []).length}
      >
        {error ? (
          <BoxBody>
            <Alert tone="danger">{t("loadFailed")}</Alert>
          </BoxBody>
        ) : (deliveries ?? []).length ? (
          (deliveries ?? []).map((d) => (
            <ActionRow
              phoneFit
              key={d.id}
              title={d.supplier_name}
              word={t(`outcomes.${d.outcome}`)}
              alert={d.outcome !== "accepted"}
              meta={
                <div className="flex flex-col gap-1">
                  <span>
                    {[
                      formatDateTime(d.recorded_at),
                      d.items,
                      d.invoice_ref ? t("deliveries.invoiceShort", { ref: d.invoice_ref }) : null,
                      d.chilled_temp_c !== null
                        ? t("deliveries.chilledShort", { reading: formatCelsius(d.chilled_temp_c) })
                        : null,
                      d.frozen_temp_c !== null
                        ? t("deliveries.frozenShort", { reading: formatCelsius(d.frozen_temp_c) })
                        : null,
                      `${t("deliveries.packagingShort")}: ${yesNo(d.packaging_ok)}`,
                      `${t("deliveries.datesShort")}: ${yesNo(d.dates_ok)}`,
                      signedBy(d.recorded_by),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {d.issue ? <span className="text-foreground">{d.issue}</span> : null}
                  {d.unapproved_reason ? (
                    <span className="text-foreground">
                      {t("deliveries.unapprovedShort", {
                        status: t(
                          `suppliers.statuses.${d.supplier_status_at_delivery ?? "not_assessed"}`,
                        ),
                        reason: d.unapproved_reason,
                      })}
                    </span>
                  ) : null}
                  <PhotoLink
                    url={d.photo_path ? photos.get(d.photo_path) : undefined}
                    label={t("photo.view")}
                    missing={d.photo_path ? t("photo.notLoaded") : undefined}
                  />
                </div>
              }
            />
          ))
        ) : (
          <EmptyState title={month ? tc("months.none") : t("deliveries.none")} />
        )}
      </ListRows>
    </div>
  );
}
