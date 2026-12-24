import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { DOC_TYPES } from "../categories";
import { NATIONS } from "../jurisdiction";
import type { WorkspaceFilters, WorkspaceTab } from "../filters";

/** The workspace filters as a plain GET form, so they work without JavaScript and can be shared. */
export async function WorkspaceFilterForm({
  action,
  tab,
  filters,
}: {
  action: string;
  tab: WorkspaceTab;
  filters: WorkspaceFilters;
}) {
  const t = await getTranslations("regulatory");
  const active = Boolean(filters.q || filters.nation || filters.type);
  return (
    <form
      method="get"
      action={action}
      aria-label={t("workspace.filtersLabel")}
      className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_12rem_12rem_auto]"
    >
      <input type="hidden" name="tab" value={tab} />
      <Field id="reg-q" label={t("workspace.search")}>
        <Input name="q" type="search" defaultValue={filters.q ?? ""} maxLength={100} />
      </Field>
      <Field id="reg-nation" label={t("workspace.nation")}>
        <Select name="nation" defaultValue={filters.nation ?? ""}>
          <option value="">{t("workspace.anyNation")}</option>
          {NATIONS.map((n) => (
            <option key={n} value={n}>
              {t(`nations.${n}`)}
            </option>
          ))}
        </Select>
      </Field>
      <Field id="reg-type" label={t("workspace.type")}>
        <Select name="type" defaultValue={filters.type ?? ""}>
          <option value="">{t("workspace.anyType")}</option>
          {DOC_TYPES.map((d) => (
            <option key={d} value={d}>
              {t(`docTypes.${d}`)}
            </option>
          ))}
        </Select>
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary">
          {t("workspace.apply")}
        </Button>
        {active ? (
          <Link
            href={`${action}?tab=${tab}`}
            className="text-accent-text inline-flex min-h-11 items-center text-sm font-semibold hover:underline"
          >
            {t("workspace.clear")}
          </Link>
        ) : null}
      </div>
    </form>
  );
}
