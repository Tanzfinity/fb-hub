import { getTranslations } from "next-intl/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { CheckboxTile } from "@/components/ui/checkbox-tile";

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
      <Card>
        <CardHeader>
          <CardTitle>{t("detailsTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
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
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("contentTitle")}</CardTitle>
          <CardDescription>{t("formattingHelp")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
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
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("audienceTitle")}</CardTitle>
          <CardDescription>{t("audienceDescription")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <Label className="flex items-center gap-3">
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
            <p className="text-muted-foreground -mt-1 text-sm">{t("rolesHint")}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {roles.map((r) => (
                <CheckboxTile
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
            <p className="text-muted-foreground -mt-1 text-sm">{t("locationsHint")}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {locations.map((l) => (
                <CheckboxTile
                  key={l.id}
                  name="targetLocationIds"
                  value={l.id}
                  label={l.name}
                  defaultChecked={values.targetLocationIds.includes(l.id)}
                />
              ))}
            </div>
          </fieldset>
        </CardContent>
      </Card>
    </>
  );
}
