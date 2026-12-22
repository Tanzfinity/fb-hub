import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FoodSafetyTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { ForbiddenError } from "@/core/permissions";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { addDays, londonToday } from "@/core/time";
import { PlanBuilder } from "@/modules/food-safety/components/haccp/plan-builder";
import { SetupNote } from "@/modules/food-safety/components/setup-note";
import { newDraft } from "@/modules/food-safety/haccp/actions";
import { loadLinkTargets, loadPlan, loadVersionContent } from "@/modules/food-safety/haccp/data";
import { setupAccess } from "@/modules/food-safety/setup";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("foodSafety");
  return { title: t("haccp.editTitle") };
}

/** The same date a year on (28 February when the date is 29 February). */
function oneYearOn(date: string) {
  const next = `${Number(date.slice(0, 4)) + 1}${date.slice(4)}`;
  return next.endsWith("-02-29") ? next.replace("-02-29", "-02-28") : next;
}

/** The draft builder for a property's HACCP plan (managers only). */
export default async function HaccpEditPage({
  params,
}: PageProps<"/app/[orgSlug]/food-safety/haccp/[planId]/edit">) {
  const { orgSlug, planId } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "food_safety");
  if (!can(ws, "food_safety.manage")) throw new ForbiddenError("food_safety.manage");
  const t = await getTranslations("foodSafety");
  const slug = ws.organisation.slug;
  const planHref = `/app/${slug}/food-safety/haccp/${planId}`;
  const today = londonToday();

  const supabase = await createClient();
  const { plan, versions } = await loadPlan(supabase, ws.organisation.id, planId);
  if (!plan) notFound();
  const setup = await setupAccess(ws, plan.locationId);
  if (!setup.allowed)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader
          back={{ href: `/app/${slug}/food-safety/haccp`, label: t("haccp.title") }}
          title={plan.propertyName}
        />
        <FoodSafetyTabs ws={ws} />
        <SetupNote access={setup} />
      </div>
    );
  const draft = versions.find((v) => v.status === "draft") ?? null;

  if (!draft) {
    // No draft open: offer to start one from the published version (a GET never writes).
    if (!versions.length) redirect(`/app/${slug}/food-safety/haccp`);
    return (
      <div className="flex flex-col gap-6">
        <PageHeader eyebrow={t("haccp.title")} title={plan.propertyName} />
        <FoodSafetyTabs ws={ws} />
        <Alert tone="info">{t("haccp.noDraft")}</Alert>
        <ActionForm action={newDraft}>
          <input type="hidden" name="orgSlug" value={slug} />
          <input type="hidden" name="planId" value={plan.id} />
          <SubmitButton className="self-start">{t("haccp.editNewDraft")}</SubmitButton>
        </ActionForm>
      </div>
    );
  }

  const [content, targets] = await Promise.all([
    loadVersionContent(supabase, ws.organisation.id, draft.id),
    loadLinkTargets(supabase, ws.organisation.id, plan.locationId),
  ]);
  if (!content.content) {
    return <Alert tone="danger">{t("haccp.loadError")}</Alert>;
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={t("haccp.title")}
        title={plan.propertyName}
        description={t("haccp.draftLine", { version: draft.version_no })}
      />
      <FoodSafetyTabs ws={ws} />
      <Alert tone="info">{t("haccp.templateNote")}</Alert>
      <PlanBuilder
        orgSlug={slug}
        planId={plan.id}
        versionId={draft.id}
        initial={content.content.draft}
        equipment={targets.equipment}
        cleaningTasks={targets.cleaningTasks}
        publisherName={ws.user.fullName ?? ws.user.email ?? ""}
        defaultReviewDate={oneYearOn(today)}
        minReviewDate={addDays(today, 1)}
        planHref={planHref}
      />
    </div>
  );
}
