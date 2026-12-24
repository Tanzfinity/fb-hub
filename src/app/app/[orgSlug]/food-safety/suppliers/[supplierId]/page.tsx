import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FoodSafetyTabs } from "@/components/app-shell/section-tabs";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ListRows } from "@/components/ui/list-row";
import { ActionRow, BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { createClient } from "@/lib/supabase/server";
import { uuidSchema } from "@/core/schemas";
import { ForbiddenError } from "@/core/permissions";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime, londonToday } from "@/core/time";
import { loadNames } from "@/modules/food-safety/data";
import { SupplierDocumentUpload } from "@/modules/food-safety/components/suppliers/document-upload";
import { SupplierStatusBadge } from "@/modules/food-safety/components/suppliers/status-badge";
import {
  RemoveSupplierDocument,
  SupplierDetailsForm,
  SupplierStatusForm,
} from "@/modules/food-safety/components/suppliers/supplier-forms";
import { loadSupplier, signSupplierDocuments } from "@/modules/food-safety/suppliers/data";
import { supplierAttention } from "@/modules/food-safety/suppliers/rules";
import { SetupNote } from "@/modules/food-safety/components/setup-note";
import { setupAccess } from "@/modules/food-safety/setup";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("foodSafety");
  return { title: t("suppliers.detailTitle") };
}

const TABS = ["details", "documents", "deliveries"] as const;

/** One supplier: approval checks and decision, history, documents and delivery checks. */
export default async function SupplierPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/food-safety/suppliers/[supplierId]">) {
  const { orgSlug, supplierId } = await params;
  const sp = await searchParams;
  const tab = TABS.find((x) => x === sp.tab) ?? "details";
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "food_safety");
  const canManage = can(ws, "food_safety.manage");
  if (!canManage && !can(ws, "food_safety.record")) throw new ForbiddenError("food_safety.record");
  if (!uuidSchema.safeParse(supplierId).success) notFound();
  const t = await getTranslations("foodSafety");
  const base = `/app/${ws.organisation.slug}/food-safety/suppliers`;
  const today = londonToday();

  const supabase = await createClient();
  const data = await loadSupplier(supabase, ws.organisation.id, supplierId);
  if (!data.supplier && !data.error) notFound();
  const { supplier, history, documents, deliveries, locationNames } = data;
  const [setup, names, links] = await Promise.all([
    setupAccess(ws, null),
    loadNames(supabase, [...history.map((h) => h.set_by), ...documents.map((d) => d.uploaded_by)]),
    // Files are for managers only; the storage policy would refuse anyone else anyway.
    canManage
      ? signSupplierDocuments(
          supabase,
          documents.map((d) => d.path),
        )
      : Promise.resolve(new Map<string, string>()),
  ]);
  const current = history[0] ?? null;
  const status = current?.status ?? "not_assessed";
  const attention = supplierAttention(
    { status, review_due_on: current?.review_due_on ?? null, docs: documents },
    today,
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: base, label: t("suppliers.back") }}
        title={supplier?.name ?? t("suppliers.detailTitle")}
        description={t("suppliers.detailDescription")}
      />
      <FoodSafetyTabs ws={ws} />
      <SetupNote access={setup} about="suppliers" />
      {data.error ? <Alert tone="danger">{t("suppliers.loadError")}</Alert> : null}
      {supplier?.archived_at ? <Alert tone="info">{t("suppliers.archivedNote")}</Alert> : null}

      <LinkTabs
        label={supplier?.name ?? t("suppliers.detailTitle")}
        tabs={TABS.map((x) => ({
          href: x === "details" ? `${base}/${supplierId}` : `${base}/${supplierId}?tab=${x}`,
          label: t(`suppliers.tabs.${x}`),
          active: x === tab,
        }))}
      />

      {tab === "details" ? (
        <>
          <TintBox heading="h2" tone="peach" title={t("suppliers.currentHeading")}>
            <BoxBody className="gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <SupplierStatusBadge status={status} />
                {current?.review_due_on ? (
                  <span className="text-sm">
                    {t("suppliers.reviewOn", { date: formatDate(current.review_due_on) })}
                  </span>
                ) : null}
                {attention.reviewOverdue ? (
                  <Badge tone="overdue">{t("suppliers.overdue")}</Badge>
                ) : null}
                {attention.expired ? (
                  <Badge tone="danger">
                    {t("suppliers.expiredDocs", { count: attention.expired })}
                  </Badge>
                ) : null}
              </div>
              {current?.condition_text ? (
                <p className="text-sm">
                  <span className="font-semibold">{t("suppliers.checks.condition")}: </span>
                  {current.condition_text}
                </p>
              ) : null}
              {status === "suspended" && current?.reason ? (
                <p className="text-sm">
                  <span className="font-semibold">{t("suppliers.checks.reason")}: </span>
                  {current.reason}
                </p>
              ) : null}
              {attention.needsReason ? (
                <Alert tone="warning">{t("suppliers.needsReasonNote")}</Alert>
              ) : null}
            </BoxBody>
            {setup.allowed && supplier ? (
              <OpenRows className="rounded-none border-t">
                <OpenRow
                  title={t("suppliers.checks.heading")}
                  meta={t("suppliers.checks.description")}
                >
                  <SupplierStatusForm
                    orgSlug={ws.organisation.slug}
                    supplierId={supplier.id}
                    last={current}
                  />
                </OpenRow>
                <OpenRow
                  title={t("suppliers.detailsHeading")}
                  meta={t("suppliers.detailsDescription")}
                >
                  <SupplierDetailsForm orgSlug={ws.organisation.slug} supplier={supplier} />
                </OpenRow>
              </OpenRows>
            ) : null}
          </TintBox>

          <ListRows
            tone="mauve"
            title={t("suppliers.historyHeading")}
            count={history.length || undefined}
          >
            {history.length ? (
              history.map((h) => (
                <ActionRow
                  key={h.id}
                  title={t(`suppliers.statuses.${h.status}`)}
                  meta={
                    <div className="flex flex-col gap-1">
                      <span>
                        {[formatDateTime(h.set_at), names.get(h.set_by ?? "")]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                      <span>
                        {[
                          h.la_registered === null
                            ? null
                            : `${t("suppliers.checks.laRegistered")}: ${t(h.la_registered ? "suppliers.checks.yes" : "suppliers.checks.no")}`,
                          h.hygiene_rating
                            ? `${t("suppliers.checks.hygieneRating")}: ${t(`suppliers.ratings.${h.hygiene_rating}`)}`
                            : null,
                          h.certification
                            ? `${h.certification}${h.certification_expires_on ? ` (${formatDate(h.certification_expires_on)})` : ""}`
                            : null,
                          h.review_due_on
                            ? t("suppliers.reviewOn", { date: formatDate(h.review_due_on) })
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                      {h.condition_text ? (
                        <span className="text-foreground">{h.condition_text}</span>
                      ) : null}
                      {h.reason ? <span className="text-foreground">{h.reason}</span> : null}
                      {h.notes ? <span className="text-foreground">{h.notes}</span> : null}
                    </div>
                  }
                />
              ))
            ) : (
              <EmptyState title={t("suppliers.noHistory")} />
            )}
          </ListRows>
        </>
      ) : null}

      {tab === "documents" ? (
        <>
          <ListRows
            title={t("suppliers.documents.heading")}
            description={t("suppliers.documents.description")}
            count={documents.length || undefined}
          >
            {documents.length ? (
              documents.map((d) => {
                const expired = d.expires_on !== null && d.expires_on < today;
                const url = links.get(d.path);
                return (
                  <ActionRow
                    key={d.id}
                    title={
                      url ? (
                        <a
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-accent-text inline-flex min-h-11 items-center underline underline-offset-4"
                        >
                          {d.title}
                        </a>
                      ) : (
                        d.title
                      )
                    }
                    meta={
                      <>
                        <p>{t(`suppliers.documents.types.${d.doc_type}`)}</p>
                        <p>
                          {[
                            d.expires_on
                              ? t("suppliers.documents.expiresOn", {
                                  date: formatDate(d.expires_on),
                                })
                              : t("suppliers.documents.noExpiry"),
                            t("suppliers.documents.uploaded", {
                              date: formatDate(d.uploaded_at.slice(0, 10)),
                            }),
                            names.get(d.uploaded_by ?? ""),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </>
                    }
                    word={expired ? t("suppliers.documents.expired") : undefined}
                    alert
                  >
                    {setup.allowed ? (
                      <RemoveSupplierDocument
                        orgSlug={ws.organisation.slug}
                        documentId={d.id}
                        title={d.title}
                      />
                    ) : null}
                  </ActionRow>
                );
              })
            ) : (
              <EmptyState title={t("suppliers.documents.none")} />
            )}
          </ListRows>
          {setup.allowed && supplier ? (
            <TintBox heading="h2" tone="mauve" title={t("suppliers.documents.addHeading")}>
              <BoxBody>
                <SupplierDocumentUpload
                  orgSlug={ws.organisation.slug}
                  orgId={ws.organisation.id}
                  supplierId={supplier.id}
                />
              </BoxBody>
            </TintBox>
          ) : null}
        </>
      ) : null}

      {tab === "deliveries" ? (
        <ListRows title={t("suppliers.deliveriesHeading")} count={deliveries.length || undefined}>
          {deliveries.length ? (
            deliveries.map((d) => (
              <ActionRow
                key={d.id}
                title={[formatDateTime(d.recorded_at), locationNames.get(d.location_id)]
                  .filter(Boolean)
                  .join(" · ")}
                word={t(`outcomes.${d.outcome}`)}
                alert={d.outcome !== "accepted"}
                meta={
                  <div className="flex flex-col gap-1">
                    {d.supplier_status_at_delivery &&
                    d.supplier_status_at_delivery !== "approved" ? (
                      <span className="text-foreground">
                        {t("suppliers.statusAtDelivery", {
                          status: t(`suppliers.statuses.${d.supplier_status_at_delivery}`),
                        })}
                      </span>
                    ) : null}
                    {d.items ? <span className="text-foreground">{d.items}</span> : null}
                    {d.issue ? <span className="text-foreground">{d.issue}</span> : null}
                    {d.unapproved_reason ? (
                      <span className="text-foreground">
                        {t("suppliers.unapprovedReason", { reason: d.unapproved_reason })}
                      </span>
                    ) : null}
                  </div>
                }
              />
            ))
          ) : (
            <EmptyState title={t("suppliers.noDeliveries")} />
          )}
        </ListRows>
      ) : null}
    </div>
  );
}
