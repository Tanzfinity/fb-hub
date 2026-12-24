import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { FileSignature, Sparkles } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/feedback";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import type { ModuleKey } from "@/core/modules";
import { can, getWorkspace } from "@/core/tenancy";
import { contractEndDate } from "@/core/time";
import { setModuleEnabled } from "../actions";
import { ModulesTabs } from "./modules-tabs";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.nav");
  return { title: t("modules") };
}

const CATEGORY_ORDER = ["operations", "knowledge", "people", "safety", "management", "commercial"];

export default async function ModulesPage({
  params,
}: PageProps<"/app/[orgSlug]/settings/modules">) {
  const { orgSlug } = await params;
  const workspace = await getWorkspace(orgSlug);
  if (!can(workspace, "modules.manage") && !can(workspace, "org.manage")) notFound();
  const canManage = can(workspace, "modules.manage");
  const t = await getTranslations("settings.modules");
  const tc = await getTranslations("moduleCategories");
  const tb = await getTranslations("businessTypes");
  const tmod = await getTranslations("moduleNames");

  const supabase = await createClient();
  const [{ data: modules }, { data: templates }] = await Promise.all([
    supabase
      .from("modules")
      .select("key, name, description, category, status, depends_on, sort_order")
      .order("sort_order"),
    supabase.from("business_templates").select("business_type, recommended_modules"),
  ]);

  const types = workspace.organisation.business_types;
  const recommendedFor = new Map<string, string[]>();
  for (const tpl of templates ?? []) {
    if (!types.includes(tpl.business_type)) continue;
    for (const m of tpl.recommended_modules) {
      recommendedFor.set(m, [...(recommendedFor.get(m) ?? []), tb(tpl.business_type as never)]);
    }
  }

  const byCategory = new Map<string, NonNullable<typeof modules>>();
  for (const m of modules ?? [])
    byCategory.set(m.category, [...(byCategory.get(m.category) ?? []), m]);
  const categories = [...byCategory.entries()].sort(
    (a, b) => CATEGORY_ORDER.indexOf(a[0]) - CATEGORY_ORDER.indexOf(b[0]),
  );
  const recommendedCount = recommendedFor.size;

  const plan = workspace.plan;
  const planEnd = contractEndDate(plan?.validTo);

  return (
    <div className="flex flex-col gap-6">
      {canManage ? <ModulesTabs orgSlug={workspace.organisation.slug} /> : null}
      {/* The plan is shown to people who manage modules only (it is not sent to anyone else). */}
      {canManage ? (
        <Card>
          <CardHeader className="flex-row items-start gap-4">
            <span className="bg-surface-muted flex size-11 shrink-0 items-center justify-center rounded-full">
              <FileSignature className="size-5" aria-hidden />
            </span>
            <div>
              <p className="eyebrow">{t("planTitle")}</p>
              <CardTitle>
                {plan
                  ? planEnd
                    ? t("planUntil", { name: plan.name, date: planEnd })
                    : t("planName", { name: plan.name })
                  : t("noPlan")}
              </CardTitle>
              <CardDescription>{plan ? t("extrasHelp") : t("noPlanHelp")}</CardDescription>
            </div>
          </CardHeader>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="flex-row items-start gap-4">
          <span className="bg-neutral-tint text-foreground flex size-11 shrink-0 items-center justify-center rounded-full">
            <Sparkles className="size-5" aria-hidden />
          </span>
          <div>
            <CardTitle>{t("introTitle")}</CardTitle>
            <CardDescription>
              {types.length > 0
                ? t("introRecommended", { count: recommendedCount })
                : t("introNoTypes")}{" "}
              {t("introAvailability")}
            </CardDescription>
          </div>
        </CardHeader>
      </Card>

      {categories.map(([category, items]) => (
        <section key={category} className="flex flex-col gap-3">
          <h2 className="eyebrow">{tc(category as never)}</h2>
          <ul className="grid gap-4 md:grid-cols-2">
            {items.map((m) => {
              const enabled = workspace.orgModules.has(m.key as ModuleKey);
              const available = m.status === "available";
              const granted = workspace.grantedModules.has(m.key as ModuleKey);
              const recommended = recommendedFor.get(m.key);
              return (
                <li key={m.key}>
                  <Card className="flex h-full flex-col">
                    <CardHeader>
                      <div className="flex flex-wrap items-center gap-2">
                        <CardTitle>{m.name}</CardTitle>
                        {enabled ? (
                          <Badge tone="success">{t("on")}</Badge>
                        ) : !available ? (
                          <Badge>{t("comingSoon")}</Badge>
                        ) : canManage && !granted ? (
                          <Badge>{t("notInPlan")}</Badge>
                        ) : null}
                        {recommended ? <Badge tone="accent">{t("recommended")}</Badge> : null}
                      </div>
                      <CardDescription>{m.description}</CardDescription>
                    </CardHeader>
                    <CardContent className="mt-auto flex flex-col gap-3">
                      {recommended ? (
                        <p className="text-muted-foreground text-xs">
                          {t("recommendedFor", { types: recommended.join(", ") })}
                        </p>
                      ) : null}
                      {m.depends_on.length > 0 ? (
                        <p className="text-muted-foreground text-xs">
                          {t("requires", {
                            modules: m.depends_on.map((d) => tmod(d as never)).join(", "),
                          })}
                        </p>
                      ) : null}
                      {available && !granted ? (
                        <p className="text-muted-foreground text-sm">{t("contactToAdd")}</p>
                      ) : null}
                      {canManage && available && granted ? (
                        <ActionForm action={setModuleEnabled}>
                          <input type="hidden" name="orgSlug" value={workspace.organisation.slug} />
                          <input type="hidden" name="moduleKey" value={m.key} />
                          <input type="hidden" name="enable" value={enabled ? "false" : "true"} />
                          <SubmitButton
                            variant={enabled ? "secondary" : "primary"}
                            size="md"
                            className="self-start"
                          >
                            {enabled ? t("turnOff") : t("turnOn")}
                          </SubmitButton>
                        </ActionForm>
                      ) : null}
                    </CardContent>
                  </Card>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
