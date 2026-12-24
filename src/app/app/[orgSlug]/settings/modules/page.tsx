import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { TintBox } from "@/components/ui/tint-box";
import { cn } from "@/lib/utils";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import type { ModuleKey } from "@/core/modules";
import { can, getWorkspace } from "@/core/tenancy";
import { contractEndDate } from "@/core/time";
import { SettingsTop } from "../_parts/settings-top";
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

  const slug = workspace.organisation.slug;
  const all = modules ?? [];
  const planName = plan
    ? planEnd
      ? t("planUntil", { name: plan.name, date: planEnd })
      : t("planName", { name: plan.name })
    : t("noPlan");

  return (
    <div className="flex flex-col gap-6">
      <SettingsTop
        ws={workspace}
        title={t("tabModules")}
        // The plan is shown to people who manage modules only (it is not sent to anyone else).
        description={
          canManage ? (
            <>
              {t("planLine", { plan: planName })}. {plan ? t("extrasHelp") : t("noPlanHelp")}
            </>
          ) : undefined
        }
      />
      {canManage ? <ModulesTabs orgSlug={slug} /> : null}

      <TintBox
        heading="h2"
        title={t("introTitle")}
        count={t("onCount", {
          on: all.filter((m) => workspace.orgModules.has(m.key as ModuleKey)).length,
          all: all.length,
        })}
        description={`${
          types.length > 0 ? t("introRecommended", { count: recommendedCount }) : t("introNoTypes")
        } ${t("introAvailability")}`}
        tone="peach"
      >
        {categories.map(([category, items]) => (
          <section key={category} aria-labelledby={`modules-${category}`}>
            <h3
              id={`modules-${category}`}
              className="border-border bg-surface-muted text-muted-foreground border-t px-5 py-2 text-sm font-semibold"
            >
              {tc(category as never)}
            </h3>
            <ul>
              {items.map((m) => {
                const enabled = workspace.orgModules.has(m.key as ModuleKey);
                const available = m.status === "available";
                const granted = workspace.grantedModules.has(m.key as ModuleKey);
                const recommended = recommendedFor.get(m.key);
                const notes = [
                  recommended ? t("recommendedFor", { types: recommended.join(", ") }) : null,
                  m.depends_on.length > 0
                    ? t("requires", {
                        modules: m.depends_on.map((d) => tmod(d as never)).join(", "),
                      })
                    : null,
                  available && !granted ? t("contactToAdd") : null,
                ].filter(Boolean);
                const word = enabled
                  ? t("on")
                  : !available
                    ? t("comingSoon")
                    : canManage && !granted
                      ? t("notInPlan")
                      : null;
                return (
                  <li
                    key={m.key}
                    className="border-border flex flex-wrap items-center gap-x-4 gap-y-2 border-t px-5 py-3"
                  >
                    <div className="min-w-0 flex-1 basis-60">
                      <p className="font-semibold break-words">{m.name}</p>
                      <p className="text-muted-foreground text-sm">{m.description}</p>
                      {notes.length ? (
                        <p className="text-muted-foreground text-sm">{notes.join(" · ")}</p>
                      ) : null}
                    </div>
                    {word ? (
                      <span
                        className={cn(
                          "font-bold",
                          enabled ? "text-accent-text" : "text-muted-foreground",
                        )}
                      >
                        {word}
                      </span>
                    ) : null}
                    {canManage && available && granted ? (
                      <ActionForm action={setModuleEnabled}>
                        <input type="hidden" name="orgSlug" value={slug} />
                        <input type="hidden" name="moduleKey" value={m.key} />
                        <input type="hidden" name="enable" value={enabled ? "false" : "true"} />
                        <SubmitButton variant="secondary" size="md">
                          <span>
                            {enabled ? t("turnOff") : t("turnOn")}
                            <span className="sr-only">, {m.name}</span>
                          </span>
                        </SubmitButton>
                      </ActionForm>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </TintBox>
    </div>
  );
}
