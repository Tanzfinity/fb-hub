import { getTranslations } from "next-intl/server";
import { LayoutTemplate } from "lucide-react";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input, Label } from "@/components/ui/form-controls";
import { applyTemplate, saveTemplate } from "../planning-actions";

/** Save this week as a template, or add a saved template's shifts to this week. */
export async function TemplatesPanel({
  orgSlug,
  locationId,
  week,
  templates,
  canSave,
}: {
  orgSlug: string;
  locationId: string;
  week: string;
  templates: { id: string; name: string }[];
  canSave: boolean;
}) {
  const t = await getTranslations("rota.templates");
  return (
    <details className="border-border bg-surface rounded-lg border">
      <summary className="flex cursor-pointer items-center gap-2 p-4 font-semibold">
        <LayoutTemplate className="size-4" aria-hidden />
        {t("title")}
      </summary>
      <div className="border-border grid gap-6 border-t p-4 md:grid-cols-2">
        <div className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold">{t("use")}</h3>
          {templates.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t("none")}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {templates.map((tpl) => (
                <li key={tpl.id} className="flex items-center justify-between gap-3">
                  <span className="truncate text-sm font-medium">{tpl.name}</span>
                  <ActionForm action={applyTemplate}>
                    <input type="hidden" name="orgSlug" value={orgSlug} />
                    <input type="hidden" name="templateId" value={tpl.id} />
                    <input type="hidden" name="week" value={week} />
                    <SubmitButton size="sm" variant="secondary">
                      {t("apply", { name: tpl.name })}
                    </SubmitButton>
                  </ActionForm>
                </li>
              ))}
            </ul>
          )}
          <p className="text-muted-foreground text-xs">{t("applyHint")}</p>
        </div>
        {canSave ? (
          <ActionForm action={saveTemplate} className="gap-3">
            <input type="hidden" name="orgSlug" value={orgSlug} />
            <input type="hidden" name="locationId" value={locationId} />
            <input type="hidden" name="week" value={week} />
            <Label htmlFor="template-name">{t("saveAs")}</Label>
            <Input
              id="template-name"
              name="name"
              maxLength={80}
              required
              placeholder={t("nameHint")}
            />
            <SubmitButton size="sm" variant="secondary" className="self-start">
              {t("save")}
            </SubmitButton>
          </ActionForm>
        ) : null}
      </div>
    </details>
  );
}
