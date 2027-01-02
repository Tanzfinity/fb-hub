import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { TintBox } from "@/components/ui/tint-box";
import { londonToday } from "@/core/time";
import { saveListening, saveListeningChoices } from "../actions";
import { PARTS, type HelpLine, type Parts } from "../shared";

export type ListeningSettings = {
  dpia: { surveys?: { on: string } };
  parts: { surveys: boolean };
  survey_min_answers: number;
  survey_written: boolean;
  thanks_seen_by: "person" | "team";
  help_lines: HelpLine[];
};
const MOST_LINES = 10;
const PART = "border-border flex flex-col gap-4 border-t px-5 pt-4 pb-5";

/** HR settings, "Listening": every part starts off. */
export async function ListeningSetup({
  slug,
  version,
  canEdit,
  parts,
  settings: s,
}: {
  slug: string;
  version: number;
  canEdit: boolean;
  parts: Parts;
  settings: ListeningSettings;
}) {
  const t = await getTranslations("hr.listening.setup");
  const lines = [...s.help_lines, ...Array(2).fill({ name: "", phone: "", web: "" })].slice(
    0,
    MOST_LINES,
  ) as HelpLine[];
  return (
    <TintBox
      id="listening"
      heading="h2"
      tone="peach"
      title={t("title")}
      description={t("hint")}
      className="scroll-mt-24"
    >
      <ActionForm key={JSON.stringify(parts)} action={saveListening} className={PART}>
        <input type="hidden" name="orgSlug" value={slug} />
        <fieldset disabled={!canEdit} className="grid min-w-0 gap-3 md:grid-cols-2">
          <legend className="sr-only">{t("switches")}</legend>
          {PARTS.map((p) => (
            <CheckboxTile
              key={p}
              name={p}
              value="on"
              label={t(`parts.${p}`)}
              hint={t(`partsHint.${p}`)}
              defaultChecked={parts[p]}
              disabled={!canEdit}
            />
          ))}
        </fieldset>
        {canEdit ? (
          <SubmitButton className="self-start max-md:w-full">{t("saveSwitches")}</SubmitButton>
        ) : null}
      </ActionForm>
      <ActionForm
        key={JSON.stringify([
          s.dpia.surveys,
          s.parts.surveys,
          s.survey_min_answers,
          s.survey_written,
          s.thanks_seen_by,
          s.help_lines,
        ])}
        action={saveListeningChoices}
        className={PART}
      >
        <input type="hidden" name="orgSlug" value={slug} />
        <input type="hidden" name="seen" value={version} />
        <fieldset disabled={!canEdit} className="flex min-w-0 flex-col gap-4">
          <legend className="sr-only">{t("choices")}</legend>
          <div className="grid items-start gap-4 md:grid-cols-2">
            <Field id="listening-dpia" label={t("dpia")} hint={t("dpiaHint")}>
              <Input
                name="dpia"
                type="date"
                max={londonToday()}
                defaultValue={s.dpia.surveys?.on ?? ""}
              />
            </Field>
            <CheckboxTile
              name="surveys"
              value="on"
              label={t("surveys")}
              hint={t("surveysHint")}
              defaultChecked={s.parts.surveys}
              disabled={!canEdit}
              className="md:mt-7"
            />
            <Field id="listening-least" label={t("least")} hint={t("leastHint")}>
              <Input
                name="least"
                type="number"
                min={5}
                max={50}
                required
                defaultValue={s.survey_min_answers}
              />
            </Field>
            <CheckboxTile
              name="written"
              value="on"
              label={t("written")}
              hint={t("writtenHint")}
              defaultChecked={s.survey_written}
              disabled={!canEdit}
              className="md:mt-7"
            />
            <Field id="listening-thanks" label={t("thanks")} hint={t("thanksHint")}>
              <Select name="thanksSeenBy" defaultValue={s.thanks_seen_by}>
                <option value="person">{t("thanksPerson")}</option>
                <option value="team">{t("thanksTeam")}</option>
              </Select>
            </Field>
          </div>
          <fieldset className="flex min-w-0 flex-col gap-4">
            <legend className="font-semibold">{t("lines")}</legend>
            <p className="text-muted-foreground text-sm">{t("linesHint")}</p>
            {lines.map((l, i) => (
              <div key={i} className="grid gap-3 md:grid-cols-3">
                <Field id={`line-name-${i}`} label={t("lineName", { n: i + 1 })}>
                  <Input name="lineName" maxLength={80} defaultValue={l.name} />
                </Field>
                <Field id={`line-phone-${i}`} label={t("linePhone", { n: i + 1 })}>
                  <Input name="linePhone" type="tel" maxLength={30} defaultValue={l.phone} />
                </Field>
                <Field id={`line-web-${i}`} label={t("lineWeb", { n: i + 1 })}>
                  <Input
                    name="lineWeb"
                    type="url"
                    maxLength={300}
                    placeholder="https://"
                    defaultValue={l.web}
                  />
                </Field>
              </div>
            ))}
          </fieldset>
        </fieldset>
        {canEdit ? (
          <SubmitButton className="self-start max-md:w-full">{t("save")}</SubmitButton>
        ) : null}
      </ActionForm>
    </TintBox>
  );
}
