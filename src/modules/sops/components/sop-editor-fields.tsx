import { getTranslations } from "next-intl/server";
import { Field, Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";

export type SopEditorValues = {
  title: string;
  categoryId: string | null;
  body: string;
  changeSummary: string;
  requiresAcknowledgement: boolean;
  targetRoleIds: string[];
  targetLocationIds: string[];
};

/** Form fields for writing a procedure. Used inside an ActionForm. */
export async function SopEditorFields({
  values,
  categories,
  roles,
  locations,
}: {
  values: SopEditorValues;
  categories: { id: string; name: string }[];
  roles: { id: string; name: string }[];
  locations: { id: string; name: string }[];
}) {
  const t = await getTranslations("sops.editor");
  return (
    <>
      <TintBox heading="h2" title={t("detailsTitle")} tone="peach">
        <BoxBody className="grid sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field id="sop-title" label={t("title")}>
              <Input
                name="title"
                required
                minLength={2}
                maxLength={160}
                defaultValue={values.title}
                placeholder={t("titlePlaceholder")}
              />
            </Field>
          </div>
          <Field id="sop-category" label={t("category")}>
            <Select name="categoryId" defaultValue={values.categoryId ?? ""}>
              <option value="">{t("noCategory")}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="sop-new-category" label={t("newCategory")} optionalLabel={t("optional")}>
            <Input name="newCategory" maxLength={80} placeholder={t("newCategoryPlaceholder")} />
          </Field>
        </BoxBody>
        <BoxBody>
          <p className="text-muted-foreground">{t("formattingHelp")}</p>
          <Field id="sop-body" label={t("body")}>
            <Textarea
              name="body"
              defaultValue={values.body}
              maxLength={50000}
              className="min-h-80 font-mono text-sm"
              placeholder={t("bodyPlaceholder")}
            />
          </Field>
          <Field id="sop-summary" label={t("changeSummary")} hint={t("changeSummaryHint")}>
            <Input name="changeSummary" maxLength={500} defaultValue={values.changeSummary} />
          </Field>
        </BoxBody>
      </TintBox>

      <TintBox
        heading="h2"
        title={t("audienceTitle")}
        tone="mauve"
        description={t("audienceDescription")}
      >
        <BoxBody>
          <Label className="flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              name="requiresAcknowledgement"
              defaultChecked={values.requiresAcknowledgement}
              className="accent-primary size-5"
            />
            {t("requiresAck")}
          </Label>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">{t("roles")}</legend>
            <p className="text-muted-foreground -mt-1">{t("rolesHint")}</p>
            <div className="grid gap-x-4 sm:grid-cols-2">
              {roles.map((r) => (
                <AudienceTick
                  key={r.id}
                  name="targetRoleIds"
                  value={r.id}
                  label={r.name}
                  defaultChecked={values.targetRoleIds.includes(r.id)}
                />
              ))}
            </div>
          </fieldset>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">{t("locations")}</legend>
            <p className="text-muted-foreground -mt-1">{t("locationsHint")}</p>
            <div className="grid gap-x-4 sm:grid-cols-2">
              {locations.map((l) => (
                <AudienceTick
                  key={l.id}
                  name="targetLocationIds"
                  value={l.id}
                  label={l.name}
                  defaultChecked={values.targetLocationIds.includes(l.id)}
                />
              ))}
            </div>
          </fieldset>
        </BoxBody>
      </TintBox>
    </>
  );
}

/** One role or property to tick. */
function AudienceTick({
  name,
  value,
  label,
  defaultChecked,
}: {
  name: string;
  value: string;
  label: string;
  defaultChecked: boolean;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3">
      <input
        type="checkbox"
        name={name}
        value={value}
        defaultChecked={defaultChecked}
        className="accent-primary size-5 shrink-0"
      />
      {label}
    </label>
  );
}
