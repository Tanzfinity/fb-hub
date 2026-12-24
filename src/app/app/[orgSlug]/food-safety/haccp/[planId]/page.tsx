import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FoodSafetyTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { BoxBody, FactRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { ForbiddenError } from "@/core/permissions";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime, londonToday } from "@/core/time";
import { HaccpVersionView } from "@/modules/food-safety/components/haccp/version-view";
import {
  HaccpPrintButton,
  RecordChangeDialog,
} from "@/modules/food-safety/components/haccp/plan-actions";
import { SetupNote } from "@/modules/food-safety/components/setup-note";
import { CHANGE_KINDS } from "@/modules/food-safety/haccp/change-kinds";
import { loadNames } from "@/modules/food-safety/data";
import { newDraft } from "@/modules/food-safety/haccp/actions";
import {
  loadLinkNames,
  loadMonitoring,
  loadPlan,
  loadVersionContent,
} from "@/modules/food-safety/haccp/data";
import { setupAccess } from "@/modules/food-safety/setup";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("foodSafety");
  return { title: t("haccp.title") };
}

/** A property's HACCP plan: the published version with live CCP monitoring, history and changes. */
export default async function HaccpPlanPage({
  params,
}: PageProps<"/app/[orgSlug]/food-safety/haccp/[planId]">) {
  const { orgSlug, planId } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "food_safety");
  const canManage = can(ws, "food_safety.manage");
  if (!canManage && !can(ws, "food_safety.record")) throw new ForbiddenError("food_safety.record");
  const t = await getTranslations("foodSafety");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/food-safety/haccp`;
  const today = londonToday();

  const supabase = await createClient();
  const { plan, versions, changes, error } = await loadPlan(supabase, ws.organisation.id, planId);
  if (!plan) notFound();
  const published = versions.find((v) => v.status === "published") ?? null;
  const draft = versions.find((v) => v.status === "draft") ?? null;
  const setup = await setupAccess(ws, plan.locationId);
  // No version published yet: people who may change it go to the draft; others back to the list.
  if (!published) redirect(setup.allowed ? `${base}/${plan.id}/edit` : base);

  const [content, week, month, names] = await Promise.all([
    loadVersionContent(supabase, ws.organisation.id, published.id),
    loadMonitoring(supabase, ws.organisation.id, published.id, today, 7),
    loadMonitoring(supabase, ws.organisation.id, published.id, today, 30),
    loadNames(supabase, [
      ...versions.map((v) => v.published_by),
      ...changes.map((c) => c.recorded_by),
    ]),
  ]);
  const linkNames = content.content
    ? await loadLinkNames(supabase, ws.organisation.id, content.content.draft)
    : new Map<string, string>();
  const overdue = published.review_due_on ? published.review_due_on < today : false;
  const loadFailed = error || content.error || week.error || month.error;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: base, label: t("haccp.title") }}
        title={plan.propertyName}
        description={t("haccp.versionLine", {
          version: published.version_no,
          date: formatDate(published.published_at?.slice(0, 10) ?? null),
        })}
      />
      <div className="print:hidden">
        <FoodSafetyTabs ws={ws} />
      </div>
      {loadFailed ? <Alert tone="danger">{t("haccp.loadError")}</Alert> : null}
      <div className="empty:hidden print:hidden">
        <SetupNote access={setup} />
      </div>

      <TintBox heading="h2" tone="peach" title={t("haccp.title")}>
        <FactRows
          facts={[
            {
              label: t("haccp.publishedBy"),
              value: `${names.get(published.published_by ?? "") ?? "—"} · ${formatDateTime(published.published_at)}`,
            },
            {
              label: t("haccp.reviewDue"),
              value: overdue
                ? `${formatDate(published.review_due_on)} · ${t("haccp.overdue")}`
                : formatDate(published.review_due_on),
              alert: overdue,
            },
            { label: t("haccp.builder.guide"), value: t(`haccp.guides.${published.guide}`) },
            { label: t("haccp.nation"), value: t(`haccp.nations.${plan.nation}`) },
          ]}
        />
        <BoxBody>
          <p className="text-muted-foreground text-sm">{t("haccp.templateNote")}</p>
          <div className="flex flex-wrap gap-3 print:hidden">
            {setup.allowed ? (
              <>
                {draft ? (
                  <Button asChild>
                    <Link href={`${base}/${plan.id}/edit`}>{t("haccp.continueDraft")}</Link>
                  </Button>
                ) : (
                  <ActionForm action={newDraft}>
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="planId" value={plan.id} />
                    <SubmitButton>{t("haccp.editNewDraft")}</SubmitButton>
                  </ActionForm>
                )}
                <RecordChangeDialog
                  orgSlug={slug}
                  planId={plan.id}
                  labels={{
                    open: t("haccp.change.open"),
                    title: t("haccp.change.title"),
                    hint: t("haccp.change.hint"),
                    kind: t("haccp.change.kind"),
                    kinds: Object.fromEntries(
                      CHANGE_KINDS.map((k) => [k, t(`haccp.change.kinds.${k}`)]),
                    ) as Record<(typeof CHANGE_KINDS)[number], string>,
                    note: t("haccp.change.note"),
                    submit: t("haccp.change.submit"),
                    cancel: t("haccp.builder.cancel"),
                  }}
                />
              </>
            ) : null}
            <HaccpPrintButton label={t("haccp.print")} />
            <Button asChild variant="secondary">
              <Link href={`/app/${slug}/reports/haccp-suppliers`}>{t("haccp.download")}</Link>
            </Button>
          </div>
        </BoxBody>
      </TintBox>

      {content.content ? (
        <HaccpVersionView
          draft={content.content.draft}
          ccpIds={content.content.ccpIds}
          linkNames={linkNames}
          monitoring={{ week: week.byCcp, month: month.byCcp }}
        />
      ) : null}

      <TintBox heading="h2" tone="cream" title={t("haccp.recordTitle")} className="print:hidden">
        <div className="border-border grid border-t md:grid-cols-2">
          <div className="flex flex-col gap-1 px-5 pt-4 pb-5">
            <h3 className="font-bold">{t("haccp.history")}</h3>
            <ul>
              {versions
                .filter((v) => v.status !== "draft")
                .map((v) => (
                  <li key={v.id}>
                    <Link
                      href={`${base}/${plan.id}/v/${v.version_no}`}
                      className="text-accent-text inline-flex min-h-11 items-center font-semibold hover:underline"
                    >
                      {t("haccp.versionLine", {
                        version: v.version_no,
                        date: formatDate(v.published_at?.slice(0, 10) ?? null),
                      })}
                    </Link>
                    {v.status === "published" ? (
                      <span className="text-muted-foreground ms-2">{t("haccp.current")}</span>
                    ) : null}
                  </li>
                ))}
            </ul>
          </div>
          <div className="border-border flex flex-col gap-2 border-t px-5 pt-4 pb-5 md:border-t-0 md:border-l">
            <h3 className="font-bold">{t("haccp.changesHeading")}</h3>
            {changes.length ? (
              <ul className="flex flex-col gap-3">
                {changes.map((c) => (
                  <li key={c.id}>
                    <p className="font-semibold">
                      {t(`haccp.change.kinds.${c.change_kind}`)} · {formatDateTime(c.recorded_at)}
                    </p>
                    {c.note ? <p>{c.note}</p> : null}
                    <p className="text-muted-foreground">{names.get(c.recorded_by ?? "") ?? "—"}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">{t("haccp.noChanges")}</p>
            )}
          </div>
        </div>
      </TintBox>
    </div>
  );
}
