import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { AssistantTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { BoxBody, FactRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { createClient } from "@/lib/supabase/server";
import { tierFor } from "@/core/ai/models";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { saveAssistantSettings } from "@/modules/assistant/actions";
import { AUTOMATION_LEVELS } from "@/modules/assistant/constants";
import { loadSettings } from "@/modules/assistant/data";

const MODE_ROW =
  "flex min-h-11 cursor-pointer items-start gap-3 py-1 has-disabled:cursor-not-allowed has-disabled:opacity-60";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("assistant.settings");
  return { title: t("title") };
}

/** How the assistant answers, what it may do and its monthly limit. */
export default async function AssistantSettingsPage({
  params,
}: PageProps<"/app/[orgSlug]/assistant/settings">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "assistant");
  requirePermission(ws, "assistant.manage");
  const t = await getTranslations("assistant.settings");
  const tc = await getTranslations("common");
  const supabase = await createClient();
  const [settings, { data: usage, error: usageError }] = await Promise.all([
    loadSettings(ws, supabase),
    supabase.rpc("ai_usage", { p_organisation_id: ws.organisation.id }),
  ]);
  // A failed read shows "Unavailable", never 0 answers.
  const used = usage?.[0] ?? {
    live_used: 0,
    practice_used: 0,
    monthly_limit: settings.monthlyLimit,
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} description={t("hint")} />
      <AssistantTabs ws={ws} />

      <TintBox heading="h2" title={t("formTitle")} tone="peach">
        <BoxBody>
          {!settings.liveConnected ? (
            <Alert tone="info" title={t("notConnectedTitle")}>
              {t("notConnected")}
            </Alert>
          ) : null}
          <ActionForm action={saveAssistantSettings}>
            <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
            <fieldset className="flex flex-col gap-3">
              <legend className="mb-2 text-sm font-medium">{t("modeLabel")}</legend>
              <label className={MODE_ROW}>
                <input
                  type="radio"
                  name="mode"
                  value="practice"
                  defaultChecked={settings.chosenMode === "practice"}
                  className="mt-1 size-5"
                />
                <span className="flex flex-col">
                  <span className="font-medium">{t("modePractice")}</span>
                  <span className="text-muted-foreground">{t("modePracticeHint")}</span>
                </span>
              </label>
              <label className={MODE_ROW}>
                <input
                  type="radio"
                  name="mode"
                  value="live"
                  defaultChecked={settings.chosenMode === "live"}
                  disabled={!settings.liveConnected}
                  className="mt-1 size-5"
                />
                <span className="flex flex-col">
                  <span className="font-medium">{t("modeLive")}</span>
                  <span className="text-muted-foreground">
                    {t("modeLiveHint", {
                      sop: t(`answers.${tierFor("sop_answer")}`),
                      copilot: t(`answers.${tierFor("copilot")}`),
                    })}
                  </span>
                </span>
              </label>
            </fieldset>
            <Field
              id="automation"
              label={t("automationLabel")}
              hint={t(`automationHint.${settings.automation}`)}
            >
              <Select name="automation" defaultValue={settings.automation}>
                {AUTOMATION_LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {t(`automation.${level}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="limit" label={t("limitLabel")} hint={t("limitHint")}>
              <Input
                name="limit"
                type="number"
                inputMode="numeric"
                min={0}
                max={100000}
                step={1}
                required
                defaultValue={settings.monthlyLimit}
              />
            </Field>
            <div>
              <SubmitButton>{t("save")}</SubmitButton>
            </div>
          </ActionForm>
        </BoxBody>
      </TintBox>

      <TintBox heading="h2" title={t("usageTitle")} tone="mauve">
        <FactRows
          facts={[
            {
              label: t("usagePracticeLabel"),
              value: usageError ? tc("unavailable") : used.practice_used,
            },
            {
              label: t("usageLiveLabel"),
              value: usageError
                ? tc("unavailable")
                : `${used.live_used} · ${t("usageLimit", { limit: used.monthly_limit })}`,
            },
          ]}
        />
        <BoxBody>
          <p className="text-muted-foreground">{t("usagePracticeNote")}</p>
          <h3 className="font-bold">{t("rulesTitle")}</h3>
          <ul className="flex list-disc flex-col gap-1 pl-5">
            <li>{t("rule1")}</li>
            <li>{t("rule2")}</li>
            <li>{t("rule3")}</li>
            <li>{t("rule4")}</li>
            <li>{t("rule5")}</li>
          </ul>
        </BoxBody>
      </TintBox>
    </div>
  );
}
