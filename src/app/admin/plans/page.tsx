import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AdminPageHeader } from "@/app/admin/admin-page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Input, Label } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { savePlan } from "../actions";
import { requireAdmin } from "../guard";
import { loaded } from "@/lib/supabase/loaded";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("platformAdmin.plans");
  return { title: t("title"), robots: { index: false, follow: false } };
}

/** Contract plans: named bundles of modules. Saving applies to every business on the plan. */
export default async function AdminPlansPage() {
  const supabase = await requireAdmin("/admin/plans");
  const t = await getTranslations("platformAdmin.plans");
  const [{ data: plans }, { data: modules }] = await Promise.all([
    loaded(
      supabase.from("plans").select("key, name, module_keys").is("archived_at", null).order("name"),
    ),
    loaded(
      supabase
        .from("modules")
        .select("key, name, depends_on, sort_order")
        .eq("status", "available")
        .order("sort_order"),
    ),
  ]);

  return (
    <>
      <AdminPageHeader title={t("title")} description={t("description")} />
      <Alert tone="warning">{t("warning")}</Alert>

      {(plans ?? []).map((plan) => (
        <Card key={plan.key}>
          <CardHeader>
            <CardTitle>{plan.name}</CardTitle>
            <CardDescription>
              {plan.module_keys.length
                ? (modules ?? [])
                    .filter((m) => plan.module_keys.includes(m.key))
                    .map((m) => m.name)
                    .join(", ")
                : t("empty")}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={savePlan} className="gap-3">
              <input type="hidden" name="key" value={plan.key} />
              <div className="flex max-w-sm flex-col gap-1">
                <Label htmlFor={`plan-${plan.key}-name`}>{t("name")}</Label>
                <Input
                  id={`plan-${plan.key}-name`}
                  name="name"
                  required
                  maxLength={80}
                  defaultValue={plan.name}
                />
              </div>
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-sm font-medium">
                  {t("legend", { name: plan.name })}
                </legend>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {(modules ?? []).map((m) => (
                    <CheckboxTile
                      key={m.key}
                      name="modules"
                      value={m.key}
                      label={m.name}
                      defaultChecked={plan.module_keys.includes(m.key)}
                    />
                  ))}
                </div>
              </fieldset>
              <SubmitButton size="sm" className="self-start">
                {t("save")}
              </SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ))}

      <Card>
        <CardHeader>
          <CardTitle>{t("newTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          <ActionForm action={savePlan} className="gap-3">
            <input type="hidden" name="create" value="1" />
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor="new-plan-key">{t("key")}</Label>
                <Input
                  id="new-plan-key"
                  name="key"
                  required
                  pattern="[a-z][a-z0-9_]{1,40}"
                  maxLength={41}
                  aria-describedby="new-plan-key-hint"
                />
                <p id="new-plan-key-hint" className="text-muted-foreground text-xs">
                  {t("keyHint")}
                </p>
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="new-plan-name">{t("name")}</Label>
                <Input id="new-plan-name" name="name" required maxLength={80} />
              </div>
            </div>
            <SubmitButton size="sm" className="self-start">
              {t("create")}
            </SubmitButton>
          </ActionForm>
        </CardContent>
      </Card>
    </>
  );
}
