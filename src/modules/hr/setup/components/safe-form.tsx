import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Field, Input } from "@/components/ui/form-controls";
import { londonToday } from "@/core/time";
import { saveSafeToSpeak } from "../actions";

const PARTS = ["cases", "accidents", "changes"] as const;
type Part = (typeof PARTS)[number];
const DATES = { cases: "dpiaCases", accidents: "dpiaAccidents", changes: "dpiaChanges" } as const;

export type SafeSettings = {
  report_readers: string[];
  outside_name: string | null;
  outside_phone: string | null;
  reports_without_name: boolean;
  dpia: Partial<Record<Part, { on: string }>>;
  /** Changes is missing until its migration is live. */
  parts: Record<"cases" | "accidents", boolean> & { changes?: boolean };
};

/** Speak up, cases, accidents and changes: who reads reports, and each part's switch with its DPIA date. */
export function SafeForm({
  orgSlug,
  version,
  settings,
  people,
}: {
  orgSlug: string;
  version: number;
  settings: SafeSettings;
  /** Those who may handle cases. */
  people: { membership_id: string; name: string }[];
}) {
  const t = useTranslations("hr.setup.safe");
  const today = londonToday();
  return (
    <ActionForm action={saveSafeToSpeak} className="md:max-w-3xl">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="seen" value={version} />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-semibold">{t("readers")}</legend>
        <p className="text-muted-foreground text-sm">
          {people.length ? t("readersHint") : t("nobody")}
        </p>
        <div className="grid gap-2 md:grid-cols-2">
          {people.map((p) => (
            <CheckboxTile
              key={p.membership_id}
              name="readers"
              value={p.membership_id}
              label={p.name}
              defaultChecked={settings.report_readers.includes(p.membership_id)}
            />
          ))}
        </div>
      </fieldset>
      <div className="grid gap-4 md:grid-cols-2">
        <Field id="safe-name" label={t("outsideName")} hint={t("outsideHint")}>
          <Input name="outsideName" maxLength={80} defaultValue={settings.outside_name ?? ""} />
        </Field>
        <Field id="safe-phone" label={t("outsidePhone")}>
          <Input
            name="outsidePhone"
            type="tel"
            maxLength={30}
            defaultValue={settings.outside_phone ?? ""}
          />
        </Field>
      </div>
      <CheckboxTile
        name="nameless"
        value="on"
        label={t("nameless")}
        hint={t("namelessHint")}
        defaultChecked={settings.reports_without_name}
      />
      {PARTS.filter((part) => settings.parts[part] !== undefined).map((part) => (
        <div key={part} className="grid items-start gap-4 md:grid-cols-2">
          <Field id={`safe-${part}`} label={t(`dpia.${part}`)} hint={t("dpiaHint")}>
            <Input
              name={DATES[part]}
              type="date"
              max={today}
              defaultValue={settings.dpia[part]?.on ?? ""}
            />
          </Field>
          <CheckboxTile
            name={part}
            value="on"
            label={t(`parts.${part}`)}
            hint={t(`partsHint.${part}`)}
            defaultChecked={settings.parts[part]}
            className="md:mt-7"
          />
        </div>
      ))}
      <SubmitButton className="self-start max-md:w-full">{t("save")}</SubmitButton>
    </ActionForm>
  );
}
