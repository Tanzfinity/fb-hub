import { getTranslations } from "next-intl/server";
import { OpenRow, OpenRows } from "@/components/ui/open-row";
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
  const te = await getTranslations("events");
  const active = fields.filter((f) => !f.archived_at).sort((a, b) => a.position - b.position);
  const archived = fields.filter((f) => f.archived_at);

  return (
    <OpenRows>
      {active.length === 0 ? (
        <p className="text-muted-foreground px-5 py-4">{t("none")}</p>
      ) : (
        <ul className="divide-border divide-y">
          {active.map((f, i) => (
            <li key={f.id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-end">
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
                    size="sm"
                    variant="ghost"
                    disabled={i === 0}
                    aria-label={t("moveUp", { name: f.name })}
                  >
                    {te("up")}
                  </SubmitButton>
                </ActionForm>
                <ActionForm action={moveField} hideSuccess>
                  <input type="hidden" name="orgSlug" value={orgSlug} />
                  <input type="hidden" name="fieldId" value={f.id} />
                  <input type="hidden" name="direction" value="down" />
                  <SubmitButton
                    size="sm"
                    variant="ghost"
                    disabled={i === active.length - 1}
                    aria-label={t("moveDown", { name: f.name })}
                  >
                    {te("down")}
                  </SubmitButton>
                </ActionForm>
                <ActionForm action={setFieldArchived} hideSuccess>
                  <input type="hidden" name="orgSlug" value={orgSlug} />
                  <input type="hidden" name="fieldId" value={f.id} />
                  <input type="hidden" name="archived" value="1" />
                  <SubmitButton
                    size="sm"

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
        <div className="px-5 py-4">
          <Alert tone="info">{t("limit", { max: MAX_FIELDS })}</Alert>
        </div>
      ) : (
        <ActionForm action={saveField} className="gap-2 px-5 py-4 sm:flex-row sm:items-end">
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
          <SubmitButton size="sm" variant="secondary">
            {t("add")}
          </SubmitButton>
        </ActionForm>
      )}

      {archived.length ? (
        <OpenRow title={t("archivedTitle", { count: archived.length })} flush>
          <p className="text-muted-foreground px-5 py-3">{t("archivedHint")}</p>
          <ul className="divide-border divide-y">
            {archived.map((f) => (
              <li key={f.id} className="flex items-center gap-3 px-5 py-2">
                <span className="min-w-0 flex-1 font-semibold break-words">{f.name}</span>
                <ActionForm action={setFieldArchived} hideSuccess>
                  <input type="hidden" name="orgSlug" value={orgSlug} />
                  <input type="hidden" name="fieldId" value={f.id} />
                  <input type="hidden" name="archived" value="0" />
                  <SubmitButton
                    size="sm"

                    variant="secondary"
                    aria-label={t("restoreName", { name: f.name })}
                  >
                    {t("restore")}
                  </SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ul>
        </OpenRow>
      ) : null}
    </OpenRows>
  );
}
