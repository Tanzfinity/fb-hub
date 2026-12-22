import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ArrowLeft, FileText, History, Truck } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { FoodSafetyTabs } from "@/components/app-shell/section-tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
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

const OUTCOME_TONE = {
  accepted: "success",
  accepted_with_issue: "warning",
  rejected: "danger",
} as const;

/** One supplier: approval checks and decision, history, documents and delivery checks. */
export default async function SupplierPage({
  params,
}: PageProps<"/app/[orgSlug]/food-safety/suppliers/[supplierId]">) {
  const { orgSlug, supplierId } = await params;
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
        eyebrow={t("suppliers.title")}
        title={supplier?.name ?? t("suppliers.detailTitle")}
        description={t("suppliers.detailDescription")}
      />
      <FoodSafetyTabs ws={ws} />
      <Link
        href={base}
        className="text-accent-text inline-flex min-h-11 items-center gap-2 self-start text-sm font-bold"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t("suppliers.back")}
      </Link>
      <SetupNote access={setup} about="suppliers" />
      {data.error ? <Alert tone="danger">{t("suppliers.loadError")}</Alert> : null}
      {supplier?.archived_at ? <Alert tone="info">{t("suppliers.archivedNote")}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("suppliers.currentHeading")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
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
        </CardContent>
      </Card>

      {setup.allowed && supplier ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("suppliers.checks.heading")}</CardTitle>
            <CardDescription>{t("suppliers.checks.description")}</CardDescription>
          </CardHeader>
          <CardContent>
            <SupplierStatusForm
              orgSlug={ws.organisation.slug}
              supplierId={supplier.id}
              last={current}
            />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("suppliers.historyHeading")}</CardTitle>
        </CardHeader>
        <CardContent>
          {history.length ? (
            <ol className="divide-border flex flex-col divide-y">
              {history.map((h) => (
                <li key={h.id} className="flex flex-col gap-1 py-3">
                  <span className="flex flex-wrap items-center gap-2">
                    <SupplierStatusBadge status={h.status} />
                    <span className="text-muted-foreground text-sm tabular-nums">
                      {[formatDateTime(h.set_at), names.get(h.set_by ?? "")]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <span className="text-muted-foreground text-sm">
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
                  {h.condition_text ? <span className="text-sm">{h.condition_text}</span> : null}
                  {h.reason ? <span className="text-sm">{h.reason}</span> : null}
                  {h.notes ? <span className="text-sm">{h.notes}</span> : null}
                </li>
              ))}
            </ol>
          ) : (
            <EmptyState icon={History} title={t("suppliers.noHistory")} />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("suppliers.documents.heading")}</CardTitle>
          <CardDescription>{t("suppliers.documents.description")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {documents.length ? (
            <ul className="divide-border flex flex-col divide-y">
              {documents.map((d) => {
                const expired = d.expires_on !== null && d.expires_on < today;
                const url = links.get(d.path);
                return (
                  <li
                    key={d.id}
                    className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <span className="flex flex-col gap-1">
                      <span className="flex flex-wrap items-center gap-2">
                        {url ? (
                          <a
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-accent-text font-semibold underline underline-offset-4"
                          >
                            {d.title}
                          </a>
                        ) : (
                          <span className="font-semibold">{d.title}</span>
                        )}
                        <Badge>{t(`suppliers.documents.types.${d.doc_type}`)}</Badge>
                        {expired ? (
                          <Badge tone="danger">{t("suppliers.documents.expired")}</Badge>
                        ) : null}
                      </span>
                      <span className="text-muted-foreground text-sm">
                        {[
                          d.expires_on
                            ? t("suppliers.documents.expiresOn", { date: formatDate(d.expires_on) })
                            : t("suppliers.documents.noExpiry"),
                          t("suppliers.documents.uploaded", {
                            date: formatDate(d.uploaded_at.slice(0, 10)),
                          }),
                          names.get(d.uploaded_by ?? ""),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    {setup.allowed ? (
                      <RemoveSupplierDocument
                        orgSlug={ws.organisation.slug}
                        documentId={d.id}
                        title={d.title}
                      />
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState icon={FileText} title={t("suppliers.documents.none")} />
          )}
          {setup.allowed && supplier ? (
            <div className="flex flex-col gap-3">
              <h3 className="text-base font-bold">{t("suppliers.documents.addHeading")}</h3>
              <SupplierDocumentUpload
                orgSlug={ws.organisation.slug}
                orgId={ws.organisation.id}
                supplierId={supplier.id}
              />
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("suppliers.deliveriesHeading")}</CardTitle>
        </CardHeader>
        <CardContent>
          {deliveries.length ? (
            <ul className="divide-border flex flex-col divide-y">
              {deliveries.map((d) => (
                <li key={d.id} className="flex flex-col gap-1 py-3">
                  <span className="flex flex-wrap items-center gap-2">
                    <Badge tone={OUTCOME_TONE[d.outcome]}>{t(`outcomes.${d.outcome}`)}</Badge>
                    <span className="text-muted-foreground text-sm tabular-nums">
                      {[formatDateTime(d.recorded_at), locationNames.get(d.location_id)]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    {d.supplier_status_at_delivery &&
                    d.supplier_status_at_delivery !== "approved" ? (
                      <span className="text-sm">
                        {t("suppliers.statusAtDelivery", {
                          status: t(`suppliers.statuses.${d.supplier_status_at_delivery}`),
                        })}
                      </span>
                    ) : null}
                  </span>
                  {d.items ? <span className="text-sm">{d.items}</span> : null}
                  {d.issue ? <span className="text-sm">{d.issue}</span> : null}
                  {d.unapproved_reason ? (
                    <span className="text-sm">
                      {t("suppliers.unapprovedReason", { reason: d.unapproved_reason })}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={Truck} title={t("suppliers.noDeliveries")} />
          )}
        </CardContent>
      </Card>

      {setup.allowed && supplier ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("suppliers.detailsHeading")}</CardTitle>
            <CardDescription>{t("suppliers.detailsDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <SupplierDetailsForm orgSlug={ws.organisation.slug} supplier={supplier} />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
