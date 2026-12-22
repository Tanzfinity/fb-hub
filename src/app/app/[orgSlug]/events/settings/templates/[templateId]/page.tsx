import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { EventsTabs } from "@/components/app-shell/section-tabs";
import { Alert } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { departmentCover } from "@/core/department-kind";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { eventsWorkspace } from "@/modules/events/access";
import { EventsLimitPage } from "@/modules/events/components/events-limit";
import { TemplateEditor } from "@/modules/events/components/template-editor";
import { loadFields, loadTemplates } from "@/modules/events/data";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("events.settings.templates");
  return { title: t("editorTitle") };
}

export default async function TemplatePage({
  params,
}: PageProps<"/app/[orgSlug]/events/settings/templates/[templateId]">) {
  const { orgSlug, templateId } = await params;
  const isNew = templateId === "new";
  if (!isNew && !UUID.test(templateId)) notFound();
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "events");
  requirePermission(ws, "events.manage");
  const [t, te] = await Promise.all([
    getTranslations("events.settings.templates"),
    getTranslations("events"),
  ]);
  const cover = await departmentCover(ws);
  if (eventsWorkspace(ws, cover, null).limited)
    return (
      <EventsLimitPage
        title={isNew ? t("newTitle") : t("editTitle")}
        back={`/app/${ws.organisation.slug}/events`}
        failed={cover.failed}
      />
    );
  const supabase = await createClient();
  const [{ fields, failed: fieldsFailed }, { templates, failed: templatesFailed }] =
    await Promise.all([
      loadFields(supabase, ws.organisation.id),
      isNew
        ? Promise.resolve({ templates: [], failed: false })
        : loadTemplates(supabase, ws.organisation.id),
    ]);
  const existing = isNew ? null : (templates.find((x) => x.id === templateId) ?? null);
  if (!isNew && !existing && !templatesFailed) notFound();
  const settingsHref = `/app/${ws.organisation.slug}/events/settings`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={ws.organisation.name}
        title={isNew ? t("newTitle") : t("editTitle")}
        description={t("editorDescription")}
        back={{ href: settingsHref, label: t("back") }}
      />
      <EventsTabs ws={ws} />
      {fieldsFailed || templatesFailed ? <Alert tone="danger">{te("loadError")}</Alert> : null}
      {existing?.archived_at ? <Alert tone="warning">{t("archivedNotice")}</Alert> : null}
      {isNew || existing ? (
        <TemplateEditor
          orgSlug={ws.organisation.slug}
          settingsHref={settingsHref}
          fields={fields}
          template={{
            id: existing?.id ?? null,
            name: existing?.name ?? "",
            eventType: existing?.event_type ?? null,
            fieldValues: existing?.field_values ?? {},
            lines: existing?.lines ?? [],
          }}
        />
      ) : null}
    </div>
  );
}
