import type { Metadata } from "next";
import { formatLongDate } from "@/core/time";
import { getTranslations } from "next-intl/server";
import { BookOpen, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { AssistantTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { StatTile, StatTileRow } from "@/components/ui/stat-tile";
import { createClient } from "@/lib/supabase/server";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { saveAssistantSettings } from "@/modules/assistant/actions";
import { AUTOMATION_LEVELS } from "@/modules/assistant/constants";
import { loadSettings } from "@/modules/assistant/data";
import { LIVE_MODELS } from "@/modules/assistant/live";

/** A mode choice as a tile; the chosen one fills with tint (DESIGN_SYSTEM, selected tiles). */
const MODE_TILE =
  "border-input bg-surface has-checked:border-primary has-checked:bg-tint has-focus-visible:outline-ring flex min-h-14 cursor-pointer items-start gap-3 rounded-[16px] border-[1.5px] p-3 has-focus-visible:outline-2 has-disabled:cursor-not-allowed has-disabled:opacity-60";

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
      <PageHeader kicker={formatLongDate(new Date())} title={t("title")} description={t("hint")} />
      <AssistantTabs ws={ws} />

      <Card>
        <CardHeader>
          <CardTitle>{t("usageTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="px-0 pb-0 sm:px-1">
          <StatTileRow>
            <StatTile
              icon={BookOpen}
              label={t("usagePracticeLabel")}
              value={used.practice_used}
              unavailable={usageError ? "unavailable" : undefined}
              footnote={t("usagePracticeNote")}
            />
            <StatTile
              icon={Sparkles}
              label={t("usageLiveLabel")}
              value={used.live_used}
              unavailable={usageError ? "unavailable" : undefined}
              footnote={usageError ? undefined : t("usageLimit", { limit: used.monthly_limit })}
            />
          </StatTileRow>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("formTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          {!settings.liveConnected ? (
            <Alert tone="info" title={t("notConnectedTitle")} className="mb-4">
              {t("notConnected")}
            </Alert>
          ) : null}
          <ActionForm action={saveAssistantSettings}>
            <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
            <fieldset className="flex flex-col gap-3">
              <legend className="mb-2 text-sm font-medium">{t("modeLabel")}</legend>
              <label className={MODE_TILE}>
                <input
                  type="radio"
                  name="mode"
                  value="practice"
                  defaultChecked={settings.chosenMode === "practice"}
                  className="mt-1 size-5"
                />
                <span className="flex flex-col">
                  <span className="font-medium">{t("modePractice")}</span>
                  <span className="text-muted-foreground text-sm">{t("modePracticeHint")}</span>
                </span>
              </label>
              <label className={MODE_TILE}>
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
                  <span className="text-muted-foreground text-sm">
                    {t("modeLiveHint", { sop: LIVE_MODELS.sop, copilot: LIVE_MODELS.copilot })}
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
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("rulesTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
            <li>{t("rule1")}</li>
            <li>{t("rule2")}</li>
            <li>{t("rule3")}</li>
            <li>{t("rule4")}</li>
            <li>{t("rule5")}</li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
