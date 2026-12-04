import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { AssistantTabs } from "@/components/app-shell/section-tabs";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { askSop } from "@/modules/assistant/actions";
import { AskPanel } from "@/modules/assistant/components/ask-panel";
import { ModeBanner } from "@/modules/assistant/components/mode-banner";
import { loadSettings } from "@/modules/assistant/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("assistant.sop");
  return { title: t("title") };
}

/** Staff questions answered from the business's published SOPs. */
export default async function AssistantSopPage({ params }: PageProps<"/app/[orgSlug]/assistant">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "assistant");
  const base = `/app/${ws.organisation.slug}/assistant`;
  if (!can(ws, "assistant.ask")) {
    if (can(ws, "assistant.copilot")) redirect(`${base}/copilot`);
    if (can(ws, "assistant.manage")) redirect(`${base}/settings`);
  }
  const t = await getTranslations("assistant.sop");
  const settings = await loadSettings(ws, await createClient());

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} description={t("hint")} />
      <AssistantTabs ws={ws} />
      <ModeBanner ws={ws} mode={settings.mode} />
      {can(ws, "assistant.ask") ? (
        <AskPanel
          orgSlug={ws.organisation.slug}
          kind="sop"
          ask={askSop}
          examples={[t("example1"), t("example2"), t("example3")]}
        />
      ) : null}
    </div>
  );
}
