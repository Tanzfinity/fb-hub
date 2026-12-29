import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { saveGrowingChoices } from "../actions";
import { FIGURES, type Figure } from "../types";

const WEEKS = [1, 2, 4, 6, 8, 12, 26];

export type GrowingChoices = {
  one_to_one_every_weeks: number | null;
  service_reminder: boolean;
  service_reminder_days: number;
  key_figures: Record<string, Figure[]>;
};

/** HR set-up, "Goals and reviews". */
export async function GrowingChoicesBox({
  slug,
  version,
  canEdit,
  choices: c,
  positions,
}: {
  slug: string;
  version: number;
  canEdit: boolean;
  choices: GrowingChoices;
  positions: { id: string; name: string }[];
}) {
  const t = await getTranslations("hr.growing");
  const weeks = [...new Set([...WEEKS, c.one_to_one_every_weeks ?? 4])].sort((a, b) => a - b);
  return (
    <TintBox heading="h2" tone="cream" title={t("titles.goals")}>
      <ActionForm action={saveGrowingChoices} className="gap-0">
        <input type="hidden" name="orgSlug" value={slug} />
        <input type="hidden" name="seen" value={version} />
        <fieldset disabled={!canEdit} className="min-w-0">
          <legend className="sr-only">{t("titles.goals")}</legend>
          <div className="border-border grid gap-4 border-t px-5 pt-4 pb-5 md:max-w-3xl md:grid-cols-2">
            <Field id="weeks" label={t("setup.weeks")} hint={t("setup.weeksHint")}>
              <Select name="weeks" defaultValue={c.one_to_one_every_weeks ?? 0}>
                <option value={0}>{t("setup.off")}</option>
                {weeks.map((w) => (
                  <option key={w} value={w}>
                    {t("setup.everyWeeks", { n: w })}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="days" label={t("setup.days")} hint={t("setup.daysHint")}>
              <Input
                type="number"
                name="days"
                min={1}
                max={150}
                required
                defaultValue={c.service_reminder_days}
              />
            </Field>
            <CheckboxTile
              name="reminder"
              value="on"
              label={t("setup.reminder")}
              defaultChecked={c.service_reminder}
              className="md:col-span-2"
            />
          </div>
          {positions.length ? (
            <>
              <div className="border-border border-t px-5 py-3">
                <h3 className="font-bold">{t("setup.figures")}</h3>
                <p className="text-muted-foreground text-sm">{t("setup.figuresHint")}</p>
              </div>
              <OpenRows className="rounded-none">
                {positions.map((p) => {
                  const chosen = c.key_figures[p.id] ?? [];
                  return (
                    <OpenRow
                      key={p.id}
                      title={p.name}
                      meta={
                        chosen.length
                          ? FIGURES.filter((f) => chosen.includes(f))
                              .map((f) => t(`figureNames.${f}`))
                              .join(", ")
                          : t("setup.noFigures")
                      }
                    >
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {FIGURES.map((f) => (
                          <CheckboxTile
                            key={f}
                            name={`figures_${p.id}`}
                            value={f}
                            label={t(`figureNames.${f}`)}
                            defaultChecked={chosen.includes(f)}
                          />
                        ))}
                      </div>
                    </OpenRow>
                  );
                })}
              </OpenRows>
            </>
          ) : null}
        </fieldset>
        {canEdit ? (
          <div className="border-border border-t px-5 py-4">
            <SubmitButton className="max-md:w-full">{t("save")}</SubmitButton>
          </div>
        ) : null}
      </ActionForm>
    </TintBox>
  );
}
