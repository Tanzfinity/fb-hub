import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { ForbiddenError } from "@/core/permissions";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime } from "@/core/time";
import { HaccpVersionView } from "@/modules/food-safety/components/haccp/version-view";
import { HaccpPrintButton } from "@/modules/food-safety/components/haccp/plan-actions";
import { loadNames } from "@/modules/food-safety/data";
import { loadLinkNames, loadPlan, loadVersionContent } from "@/modules/food-safety/haccp/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("foodSafety");
  return { title: t("haccp.title") };
}

/** One published (or superseded) version of a HACCP plan, read-only and printable. */
export default async function HaccpVersionPage({
  params,
}: PageProps<"/app/[orgSlug]/food-safety/haccp/[planId]/v/[versionNo]">) {
  const { orgSlug, planId, versionNo } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "food_safety");
  if (!can(ws, "food_safety.manage") && !can(ws, "food_safety.record")) {
    throw new ForbiddenError("food_safety.record");
  }
  const t = await getTranslations("foodSafety");

  const supabase = await createClient();
  const { plan, versions } = await loadPlan(supabase, ws.organisation.id, planId);
  const version = versions.find((v) => String(v.version_no) === versionNo && v.status !== "draft");
  if (!plan || !version) notFound();
  const [content, names] = await Promise.all([
    loadVersionContent(supabase, ws.organisation.id, version.id),
    loadNames(supabase, [version.published_by]),
  ]);
  const linkNames = content.content
    ? await loadLinkNames(supabase, ws.organisation.id, content.content.draft)
    : new Map<string, string>();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={t("haccp.title")}
        title={plan.propertyName}
        description={t("haccp.versionLine", {
          version: version.version_no,
          date: formatDate(version.published_at?.slice(0, 10) ?? null),
        })}
      />
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <Link
          href={`/app/${ws.organisation.slug}/food-safety/haccp/${plan.id}`}
          className="text-accent-text inline-flex min-h-11 items-center font-bold"
        >
          {t("haccp.backToPlan")}
        </Link>
        <HaccpPrintButton label={t("haccp.print")} />
      </div>
      {version.status === "superseded" ? (
        <Alert tone="warning">{t("haccp.supersededNote")}</Alert>
      ) : null}
      <p className="text-sm">
        {t("haccp.publishedBy")}: {names.get(version.published_by ?? "") ?? "—"} ·{" "}
        {formatDateTime(version.published_at)} · {t("haccp.reviewDue")}:{" "}
        {formatDate(version.review_due_on)}
      </p>
      {content.content ? (
        <HaccpVersionView
          draft={content.content.draft}
          ccpIds={content.content.ccpIds}
          linkNames={linkNames}
        />
      ) : (
        <Alert tone="danger">{t("haccp.loadError")}</Alert>
      )}
    </div>
  );
}
