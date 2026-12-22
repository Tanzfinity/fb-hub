import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ChevronRight, ClipboardCheck } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { FoodSafetyTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { Field, Select } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { ForbiddenError } from "@/core/permissions";
import { listMyProperties } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { startPlan } from "@/modules/food-safety/haccp/actions";
import { loadPlansOverview } from "@/modules/food-safety/haccp/data";
import { NATIONS, suggestNation } from "@/modules/food-safety/haccp/nation";
import { setupAccess } from "@/modules/food-safety/setup";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("foodSafety");
  return { title: t("haccp.title") };
}

/** HACCP plans: one per property, its current version and review date, or a way to start one. */
export default async function HaccpPage({ params }: PageProps<"/app/[orgSlug]/food-safety/haccp">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "food_safety");
  const canManage = can(ws, "food_safety.manage");
  if (!canManage && !can(ws, "food_safety.record")) throw new ForbiddenError("food_safety.record");
  const t = await getTranslations("foodSafety");
  const base = `/app/${ws.organisation.slug}/food-safety/haccp`;
  const today = londonToday();

  const supabase = await createClient();
  const [properties, overview, postcodes] = await Promise.all([
    listMyProperties(ws),
    loadPlansOverview(supabase, ws.organisation.id),
    supabase.from("locations").select("id, postcode").eq("organisation_id", ws.organisation.id),
  ]);
  const postcodeBy = new Map((postcodes.data ?? []).map((l) => [l.id, l.postcode]));
  const accessBy = new Map(
    await Promise.all(properties.map(async (p) => [p.id, await setupAccess(ws, p.id)] as const)),
  );
  const planBy = new Map(overview.plans.map((p) => [p.locationId, p]));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={t("title")}
        title={t("haccp.title")}
        description={t("haccp.description")}
      />
      <FoodSafetyTabs ws={ws} />
      {overview.error ? <Alert tone="danger">{t("haccp.loadError")}</Alert> : null}
      <Alert tone="info">{t("haccp.templateNote")}</Alert>

      {properties.length ? (
        <ul className="grid gap-4 md:grid-cols-2">
          {properties.map((property) => {
            const plan = planBy.get(property.id);
            const access = accessBy.get(property.id);
            const published = plan?.published ?? null;
            const overdue = published?.review_due_on ? published.review_due_on < today : false;
            const suggested = suggestNation(postcodeBy.get(property.id) ?? null);
            return (
              <li key={property.id}>
                <Card className="h-full">
                  <CardHeader>
                    <CardTitle>{property.name}</CardTitle>
                    <CardDescription>
                      {overview.error
                        ? t("notLoaded")
                        : published
                          ? t("haccp.versionLine", {
                              version: published.version_no,
                              date: formatDate(published.published_at?.slice(0, 10) ?? null),
                            })
                          : plan?.draft
                            ? t("haccp.draftOnly")
                            : t("haccp.noPlan")}
                    </CardDescription>
                  </CardHeader>
                  {/* Half a plan would read as "no plan" and offer to start one. */}
                  {overview.error ? null : (
                    <CardContent className="flex flex-col gap-3">
                      {published?.review_due_on ? (
                        <p className="flex flex-wrap items-center gap-2 text-sm">
                          {t("haccp.reviewBy", { date: formatDate(published.review_due_on) })}
                          {overdue ? <Badge tone="overdue">{t("haccp.overdue")}</Badge> : null}
                        </p>
                      ) : null}
                      {plan?.draft && published ? (
                        <p className="text-sm">{t("haccp.draftInProgress")}</p>
                      ) : null}
                      {plan && (published || access?.allowed) ? (
                        <Link
                          href={published ? `${base}/${plan.id}` : `${base}/${plan.id}/edit`}
                          className="text-accent-text inline-flex min-h-11 items-center gap-1 self-start font-bold"
                        >
                          {published ? t("haccp.open") : t("haccp.continueDraft")}
                          <ChevronRight className="size-4" aria-hidden />
                        </Link>
                      ) : plan ? (
                        <p className="text-muted-foreground text-sm">
                          {t("haccp.notPublishedYet")}
                        </p>
                      ) : access?.allowed ? (
                        <ActionForm action={startPlan} className="gap-3">
                          <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
                          <input type="hidden" name="locationId" value={property.id} />
                          <Field
                            id={`nation-${property.id}`}
                            label={t("haccp.nation")}
                            hint={suggested ? t("haccp.nationSuggested") : t("haccp.nationHint")}
                          >
                            <Select name="nation" defaultValue={suggested ?? ""} required>
                              <option value="" disabled>
                                {t("haccp.nationChoose")}
                              </option>
                              {NATIONS.map((n) => (
                                <option key={n} value={n}>
                                  {t(`haccp.nations.${n}`)}
                                </option>
                              ))}
                            </Select>
                          </Field>
                          <SubmitButton className="self-start">{t("haccp.start")}</SubmitButton>
                        </ActionForm>
                      ) : (
                        <p className="text-muted-foreground text-sm">
                          {access?.note === "failed"
                            ? t("setup.checkFailed")
                            : access?.note
                              ? t("setup.planByKitchen")
                              : t("haccp.askManager")}
                        </p>
                      )}
                    </CardContent>
                  )}
                </Card>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState icon={ClipboardCheck} title={t("noProperty")} />
      )}
    </div>
  );
}
