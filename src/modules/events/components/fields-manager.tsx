import { getTranslations } from "next-intl/server";
import { ArrowDown, ArrowUp } from "lucide-react";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert } from "@/components/ui/feedback";
import { Input, Label } from "@/components/ui/form-controls";
import { moveField, saveField, setFieldArchived } from "../actions";
import { MAX_FIELDS } from "../constants";
import type { EventField } from "../fields";

/**
 * The extra booking fields (events managers): add, rename in place, reorder, and retire.
 * Retired fields keep the answers already given. Every control is a plain form, so it works
 * without JavaScript.
 */
export async function FieldsManager({
  orgSlug,
  fields,
}: {
  orgSlug: string;
  fields: EventField[];
}) {
  const t = await getTranslations("events.settings.fields");
  const active = fields.filter((f) => !f.archived_at).sort((a, b) => a.position - b.position);
  const archived = fields.filter((f) => f.archived_at);

  return (
    <div className="flex flex-col gap-4">
      {active.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t("none")}</p>
      ) : (
        <ul className="divide-border border-border divide-y rounded-md border">
          {active.map((f, i) => (
            <li key={f.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-end">
              <ActionForm
                action={saveField}
                hideSuccess
                className="flex-1 gap-2 sm:flex-row sm:items-end"
              >
                <input type="hidden" name="orgSlug" value={orgSlug} />
                <input type="hidden" name="fieldId" value={f.id} />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <Label htmlFor={`field-name-${f.id}`}>{t("name")}</Label>
                  <Input
                    id={`field-name-${f.id}`}
                    name="name"
                    required
                    minLength={2}
                    maxLength={60}
                    defaultValue={f.name}
                  />
                </div>
                <SubmitButton
                  size="sm"
                  className="h-11 sm:h-9"
                  variant="secondary"
                  aria-label={t("saveName", { name: f.name })}
                >
                  {t("save")}
                </SubmitButton>
              </ActionForm>
              <div className="flex items-center gap-1">
                <ActionForm action={moveField} hideSuccess>
                  <input type="hidden" name="orgSlug" value={orgSlug} />
                  <input type="hidden" name="fieldId" value={f.id} />
                  <input type="hidden" name="direction" value="up" />
                  <SubmitButton
                    size="icon"
                    variant="ghost"
                    disabled={i === 0}
                    aria-label={t("moveUp", { name: f.name })}
                  >
                    <ArrowUp aria-hidden />
                  </SubmitButton>
                </ActionForm>
                <ActionForm action={moveField} hideSuccess>
                  <input type="hidden" name="orgSlug" value={orgSlug} />
                  <input type="hidden" name="fieldId" value={f.id} />
                  <input type="hidden" name="direction" value="down" />
                  <SubmitButton
                    size="icon"
                    variant="ghost"
                    disabled={i === active.length - 1}
                    aria-label={t("moveDown", { name: f.name })}
                  >
                    <ArrowDown aria-hidden />
                  </SubmitButton>
                </ActionForm>
                <ActionForm action={setFieldArchived} hideSuccess>
                  <input type="hidden" name="orgSlug" value={orgSlug} />
                  <input type="hidden" name="fieldId" value={f.id} />
                  <input type="hidden" name="archived" value="1" />
                  <SubmitButton
                    size="sm"
                    className="h-11 sm:h-9"
                    variant="ghost"
                    aria-label={t("archiveName", { name: f.name })}
                  >
                    {t("archive")}
                  </SubmitButton>
                </ActionForm>
              </div>
            </li>
          ))}
        </ul>
      )}

      {active.length >= MAX_FIELDS ? (
        <Alert tone="info">{t("limit", { max: MAX_FIELDS })}</Alert>
      ) : (
        <ActionForm action={saveField} className="gap-2 sm:flex-row sm:items-end">
          <input type="hidden" name="orgSlug" value={orgSlug} />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <Label htmlFor="field-name-new">{t("addLabel")}</Label>
            <Input
              id="field-name-new"
              name="name"
              required
              minLength={2}
              maxLength={60}
              placeholder={t("addPlaceholder")}
            />
          </div>
          <SubmitButton size="sm" className="h-11 sm:h-9">
            {t("add")}
          </SubmitButton>
        </ActionForm>
      )}

      {archived.length ? (
        <details className="border-border rounded-md border">
          <summary className="cursor-pointer px-3 py-2 text-sm font-semibold">
            {t("archivedTitle", { count: archived.length })}
          </summary>
          <p className="text-muted-foreground px-3 text-sm">{t("archivedHint")}</p>
          <ul className="divide-border divide-y">
            {archived.map((f) => (
              <li key={f.id} className="flex items-center gap-3 px-3 py-2">
                <span className="min-w-0 flex-1 font-medium break-words">{f.name}</span>
                <ActionForm action={setFieldArchived} hideSuccess>
                  <input type="hidden" name="orgSlug" value={orgSlug} />
                  <input type="hidden" name="fieldId" value={f.id} />
                  <input type="hidden" name="archived" value="0" />
                  <SubmitButton
                    size="sm"
                    className="h-11 sm:h-9"
                    variant="secondary"
                    aria-label={t("restoreName", { name: f.name })}
                  >
                    {t("restore")}
                  </SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
