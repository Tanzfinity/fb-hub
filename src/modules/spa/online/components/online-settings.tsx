// Online booking set-up (spa.manage): on or off, the rules, the websites that may show it and the
// codes to paste. Every rule is checked again in the database functions.
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import type { SpaSettings } from "../../data";
import { embedCodes, type Blocker } from "../embed";
import { saveOnlineAction, saveOnlineSitesAction } from "../setup-actions";
import { CopyText } from "./copy-text";

const DEFAULT_ACCENT = "#0a7266";

function Tick({
  name,
  checked,
  label,
  hint,
}: {
  name: string;
  checked: boolean;
  label: string;
  hint?: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
        <input
          type="checkbox"
          name={name}
          defaultChecked={checked}
          aria-describedby={hint ? `spa-on-${name}-hint` : undefined}
          className="size-5 shrink-0"
        />
        {label}
      </label>
      {hint ? (
        <p id={`spa-on-${name}-hint`} className="text-muted-foreground text-sm">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export async function OnlineSettingsForm({
  orgSlug,
  locationId,
  settings: s,
}: {
  orgSlug: string;
  locationId: string;
  settings: SpaSettings | null;
}) {
  const t = await getTranslations("spa.online");
  const number = (
    name: "daysAhead" | "minNoticeHours" | "cancelHours" | "dailyLimit",
    value: number,
    min: number,
    max: number,
  ) => (
    <Field id={`spa-on-${name}`} label={t(name)} hint={t(`${name}Hint`)}>
      <Input type="number" name={name} required min={min} max={max} defaultValue={value} />
    </Field>
  );
  return (
    <ActionForm action={saveOnlineAction}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />
      <Tick name="enabled" checked={s?.online_enabled ?? false} label={t("enabled")} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="spa-on-slug" label={t("slug")} hint={t("slugHint")}>
          <Input name="slug" maxLength={48} defaultValue={s?.online_slug ?? ""} />
        </Field>
        <Field id="spa-on-phone" label={t("phone")} hint={t("phoneHint")}>
          <Input
            name="phone"
            type="tel"
            maxLength={30}
            defaultValue={s?.online_contact_phone ?? ""}
          />
        </Field>
        <Field id="spa-on-privacyUrl" label={t("privacyUrl")} hint={t("privacyUrlHint")}>
          <Input
            name="privacyUrl"
            type="url"
            maxLength={300}
            placeholder="https://"
            defaultValue={s?.online_privacy_url ?? ""}
          />
        </Field>
        {number("daysAhead", s?.online_days_ahead ?? 60, 1, 180)}
        {number("minNoticeHours", s?.online_min_notice_hours ?? 24, 0, 72)}
        {number("cancelHours", s?.online_cancel_hours ?? 24, 0, 168)}
        {number("dailyLimit", s?.online_daily_limit ?? 50, 1, 200)}
      </div>
      <Tick
        name="autoConfirm"
        checked={s?.online_auto_confirm ?? false}
        label={t("autoConfirm")}
        hint={t("autoConfirmHint")}
      />
      <Field id="spa-on-policy" label={t("policy")} hint={t("policyHint")}>
        <Textarea
          name="policy"
          rows={4}
          maxLength={2000}
          defaultValue={s?.online_policy_text ?? ""}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="spa-on-theme" label={t("theme")}>
          <Select name="theme" defaultValue={s?.online_theme ?? "light"}>
            <option value="light">{t("themes.light")}</option>
            <option value="dark">{t("themes.dark")}</option>
          </Select>
        </Field>
        <div className="flex flex-col gap-2">
          <Field id="spa-on-accent" label={t("accent")}>
            <Input
              type="color"
              name="accent"
              className="w-24 p-1"
              defaultValue={s?.online_accent ?? DEFAULT_ACCENT}
            />
          </Field>
          <Tick name="useAccent" checked={Boolean(s?.online_accent)} label={t("useAccent")} />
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
  const t = await getTranslations("spa.online");
  return (
    <ActionForm action={saveOnlineSitesAction}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />
      <Field id="spa-on-sites" label={t("sites")} hint={t("sitesHint")}>
        <Textarea
          key={sites.join()}
          name="sites"
          rows={4}
          maxLength={4000}
          placeholder="https://www.example.co.uk"
          defaultValue={sites.join("\n")}
        />
      </Field>
      <Tick name="pairs" checked={sites.length === 0} label={t("pairs")} />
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
  const t = await getTranslations("spa.online.codes");
  const codes = embedCodes(base, slug, title);
  return (
    <div className="flex flex-col gap-6">
      {(["link", "button", "script", "frame"] as const).map((kind) => (
        <CopyText
          key={kind}
          id={`spa-on-code-${kind}`}
          label={t(kind)}
          hint={t(`${kind}Hint`)}
          value={codes[kind]}
        />
      ))}
    </div>
  );
}

export async function OnlineBlockers({ blockers }: { blockers: Blocker[] }) {
  const t = await getTranslations("spa.online.blockers");
  return (
    <ul className="flex list-disc flex-col gap-1 pl-5">
      {blockers.map((b) => (
        <li key={b.kind + ("name" in b ? b.name : "")}>
          {"name" in b ? t(b.kind, { name: b.name }) : t(b.kind)}
        </li>
      ))}
    </ul>
  );
}
