import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { BookOpen, History, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { AssistantTabs } from "@/components/app-shell/section-tabs";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople } from "@/core/people";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { formatDateTime, formatLongDate } from "@/core/time";
import { logRowTone } from "@/modules/assistant/log-row";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("assistant.log");
  return { title: t("title") };
}

const OUTCOME_TONE = {
  pending: "neutral",
  answered: "success",
  no_source: "warning",
  safety: "warning",
  declined: "neutral",
  error: "danger",
} as const;

/** The last 200 questions (kept for 90 days), for assistant managers. */
export default async function AssistantLogPage({
  params,
}: PageProps<"/app/[orgSlug]/assistant/log">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "assistant");
  requirePermission(ws, "assistant.manage");
  const t = await getTranslations("assistant.log");
  const supabase = await createClient();
  const [{ data, error }, people] = await Promise.all([
    supabase
      .from("ai_requests")
      .select(
        "id, user_id, kind, mode, question, outcome, model, input_tokens, output_tokens, tasks_created, created_at",
      )
      .eq("organisation_id", ws.organisation.id)
      .order("created_at", { ascending: false })
      .order("id")
      .limit(200),
    listPeople(ws),
  ]);
  const rows = data ?? [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader kicker={formatLongDate(new Date())} title={t("title")} description={t("hint")} />
      <AssistantTabs ws={ws} />
      {error ? <Alert tone="danger">{t("loadError")}</Alert> : null}
      {error ? null : rows.length === 0 ? (
        <EmptyState icon={History} title={t("noneTitle")} body={t("none")} />
      ) : (
        <ListRows label={t("title")}>
          {rows.map((r) => (
            <ListRow
              key={r.id}
              icon={r.kind === "sop" ? BookOpen : Sparkles}
              tone={logRowTone(r.outcome)}
              title={r.question}
              fullTitle
              meta={[
                formatDateTime(r.created_at),
                displayName(people, r.user_id),
                t(`kind.${r.kind}`),
                t(`mode.${r.mode}`),
                r.mode === "live" && r.model
                  ? t("tokens", { input: r.input_tokens ?? 0, output: r.output_tokens ?? 0 })
                  : null,
                r.tasks_created ? t("tasks", { count: r.tasks_created }) : null,
              ]
                .filter(Boolean)
                .join(" · ")}
              status={{ label: t(`outcome.${r.outcome}`), tone: OUTCOME_TONE[r.outcome] }}
            />
          ))}
        </ListRows>
      )}
    </div>
  );
}
