// Online enquiries set-up (events.manage): on or off, the words, the websites that may show the
// form and the codes to paste. Every rule is checked again in the database functions.
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { CopyText } from "@/core/visitor/copy-text";
import { embedCodes } from "@/core/visitor/sites";
import { Tick } from "@/core/visitor/tick";
import type { Database } from "@/lib/supabase/database.types";
import { saveOnlineAction, saveOnlineSitesAction } from "../setup-actions";

export type OnlineSettings = Pick<
  Database["public"]["Tables"]["ev_online_settings"]["Row"],
  | "enabled"
  | "slug"
  | "phone"
  | "privacy_url"
  | "intro"
  | "accent"
  | "theme"
  | "daily_limit"
  | "retention_months"
>;
const DEFAULT_ACCENT = "#7b3f66";

export async function OnlineSettingsForm({
  orgSlug,
  locationId,
  settings: s,
}: {
  orgSlug: string;
  locationId: string;
  settings: OnlineSettings | null;
}) {
  const t = await getTranslations("events.online");
  return (
    <ActionForm action={saveOnlineAction}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />
      <Tick id="ev-on" name="enabled" checked={s?.enabled ?? false} label={t("enabled")} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="ev-on-slug" label={t("slug")} hint={t("slugHint")}>
          <Input name="slug" maxLength={48} defaultValue={s?.slug ?? ""} />
        </Field>
        <Field id="ev-on-phone" label={t("phone")} hint={t("phoneHint")}>
          <Input name="phone" type="tel" maxLength={30} defaultValue={s?.phone ?? ""} />
        </Field>
        <Field id="ev-on-privacyUrl" label={t("privacyUrl")} hint={t("privacyUrlHint")}>
          <Input
            name="privacyUrl"
            type="url"
            maxLength={300}
            placeholder="https://"
            defaultValue={s?.privacy_url ?? ""}
          />
        </Field>
        <Field id="ev-on-dailyLimit" label={t("dailyLimit")} hint={t("dailyLimitHint")}>
          <Input
            type="number"
            name="dailyLimit"
            required
            min={1}
            max={200}
            defaultValue={s?.daily_limit ?? 30}
          />
        </Field>
        <Field
          id="ev-on-retentionMonths"
          label={t("retentionMonths")}
          hint={t("retentionMonthsHint")}
        >
          <Input
            type="number"
            name="retentionMonths"
            required
            min={3}
            max={36}
            defaultValue={s?.retention_months ?? 12}
          />
        </Field>
      </div>
      <Field id="ev-on-intro" label={t("intro")} hint={t("introHint")}>
        <Textarea name="intro" rows={3} maxLength={1000} defaultValue={s?.intro ?? ""} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="ev-on-theme" label={t("theme")}>
          <Select name="theme" defaultValue={s?.theme ?? "light"}>
            <option value="light">{t("themes.light")}</option>
            <option value="dark">{t("themes.dark")}</option>
          </Select>
        </Field>
        <div className="flex flex-col gap-2">
          <Field id="ev-on-accent" label={t("accent")}>
            <Input
              type="color"
              name="accent"
              className="w-24 p-1"
              defaultValue={s?.accent ?? DEFAULT_ACCENT}
            />
          </Field>
          <Tick id="ev-on" name="useAccent" checked={Boolean(s?.accent)} label={t("useAccent")} />
        </div>
      </div>
      <SubmitButton size="md" className="self-start">
        {t("save")}
      </SubmitButton>
    </ActionForm>
  );
}

export async function OnlineSitesForm({
  orgSlug,
  locationId,
  sites,
}: {
  orgSlug: string;
  locationId: string;
  sites: string[];
}) {
  const t = await getTranslations("events.online");
  return (
    <ActionForm action={saveOnlineSitesAction}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />
      <Field id="ev-on-sites" label={t("sites")} hint={t("sitesHint")}>
        <Textarea
          key={sites.join()}
          name="sites"
          rows={4}
          maxLength={4000}
          placeholder="https://www.example.co.uk"
          defaultValue={sites.join("\n")}
        />
      </Field>
      <Tick id="ev-on" name="pairs" checked={sites.length === 0} label={t("pairs")} />
      <SubmitButton size="md" className="self-start">
        {t("saveSites")}
      </SubmitButton>
    </ActionForm>
  );
}

export async function OnlineCodes({
  base,
  slug,
  title,
}: {
  base: string;
  slug: string;
  title: string;
}) {
  const t = await getTranslations("events.online.codes");
  const codes = embedCodes("events", { base, slug, title, button: t("buttonWords") });
  return (
    <div className="flex flex-col gap-6">
      {(["link", "button", "script", "frame"] as const).map((kind) => (
        <CopyText
          key={kind}
          id={`ev-on-code-${kind}`}
          label={t(kind)}
          hint={t(`${kind}Hint`)}
          value={codes[kind]}
        />
      ))}
    </div>
  );
}
