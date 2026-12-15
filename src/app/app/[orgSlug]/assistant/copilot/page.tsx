import type { Metadata } from "next";
import { formatLongDate } from "@/core/time";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { AssistantTabs } from "@/components/app-shell/section-tabs";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { askCopilot, createSuggestedTask, getBriefing } from "@/modules/assistant/actions";
import { AskPanel } from "@/modules/assistant/components/ask-panel";
import { BriefingPanel } from "@/modules/assistant/components/briefing-panel";
import { ModeBanner } from "@/modules/assistant/components/mode-banner";
import { linkedQuestion } from "@/modules/assistant/constants";
import { loadSettings } from "@/modules/assistant/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("assistant.copilot");
  return { title: t("title") };
}

/** The Manager Copilot: questions about today's work, from records the manager can see. */
export default async function CopilotPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/assistant/copilot">) {
  const [{ orgSlug }, sp] = await Promise.all([params, searchParams]);
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "assistant");
  requirePermission(ws, "assistant.copilot");
  const t = await getTranslations("assistant.copilot");
  const [settings, { current }] = await Promise.all([
    loadSettings(ws, await createClient()),
    getCurrentProperty(ws),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={formatLongDate(new Date())}
        title={t("title")}
        description={current ? t("hintProperty", { property: current.name }) : t("hint")}
      />
      <AssistantTabs ws={ws} />
      <AskPanel
        // A new linked question (?q=) on the same page starts a fresh box.
        key={linkedQuestion(sp.q) ?? ""}
        orgSlug={ws.organisation.slug}
        kind="copilot"
        ask={askCopilot}
        createTask={ws.enabledModules.has("tasks") ? createSuggestedTask : undefined}
        examples={[t("example1"), t("example2"), t("example3"), t("example4")]}
        banner={<ModeBanner ws={ws} mode={settings.mode} pill={false} />}
        mode={settings.mode}
        initialQuestion={linkedQuestion(sp.q)}
      />
      <BriefingPanel orgSlug={ws.organisation.slug} brief={getBriefing} />
    </div>
  );
}
