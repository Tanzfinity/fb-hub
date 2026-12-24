import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input, Label } from "@/components/ui/form-controls";
import { cn } from "@/lib/utils";
import { saveTemplate } from "../planning-actions";

/** Save this week as a template; templates are used from the board's Build week window. */
export async function TemplatesPanel({
  orgSlug,
  locationId,
  week,
  templates,
  canSave,
  tucked = false,
}: {
  orgSlug: string;
  locationId: string;
  week: string;
  templates: { id: string; name: string }[];
  canSave: boolean;
  /** On a computer, show nothing until the board's Templates button opens it. */
  tucked?: boolean;
}) {
  const t = await getTranslations("rota.templates");
  return (
    <details
      id="templates"
      className={cn(
        "bg-surface scroll-mt-24 rounded-(--radius-box) border border-(--card-edge)",
        tucked && "md:[&:not([open])]:hidden",
      )}
    >
      <summary className="cursor-pointer p-4 font-semibold">{t("title")}</summary>
      <div className="border-border grid gap-6 border-t p-4 md:grid-cols-2">
        <div className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold">{t("use")}</h3>
          {templates.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t("none")}</p>
          ) : (
            <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
              {templates.map((tpl) => (
                <li key={tpl.id}>{tpl.name}</li>
              ))}
            </ul>
          )}
          <p className="text-muted-foreground text-xs">{t("useHint")}</p>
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
            <SubmitButton variant="secondary" className="self-start">
              {t("save")}
            </SubmitButton>
          </ActionForm>
        ) : null}
      </div>
    </details>
  );
}
