import type { Metadata } from "next";
import { formatLongDate } from "@/core/time";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { AssistantTabs } from "@/components/app-shell/section-tabs";
import { Card, CardContent } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { askSop } from "@/modules/assistant/actions";
import { AskPanel } from "@/modules/assistant/components/ask-panel";
import { ModeBanner } from "@/modules/assistant/components/mode-banner";
import { linkedQuestion } from "@/modules/assistant/constants";
import { loadSettings } from "@/modules/assistant/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("assistant.sop");
  return { title: t("title") };
}

/** Staff questions answered from the business's published SOPs. */
export default async function AssistantSopPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/assistant">) {
  const [{ orgSlug }, sp] = await Promise.all([params, searchParams]);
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
      <PageHeader kicker={formatLongDate(new Date())} title={t("title")} description={t("hint")} />
      <AssistantTabs ws={ws} />
      {can(ws, "assistant.ask") ? (
        <AskPanel
          // A new linked question (?q=) on the same page starts a fresh box.
          key={linkedQuestion(sp.q) ?? ""}
          orgSlug={ws.organisation.slug}
          kind="sop"
          ask={askSop}
          examples={[t("example1"), t("example2"), t("example3")]}
          banner={<ModeBanner ws={ws} mode={settings.mode} pill={false} />}
          mode={settings.mode}
          initialQuestion={linkedQuestion(sp.q)}
        />
      ) : (
        <Card>
          <CardContent className="pt-6">
            <ModeBanner ws={ws} mode={settings.mode} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
