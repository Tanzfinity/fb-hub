import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { FileText, Plus } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { formatLongDate } from "@/core/time";
import { EventsTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { departmentCover } from "@/core/department-kind";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { eventsWorkspace } from "@/modules/events/access";
import { EventsLimitPage } from "@/modules/events/components/events-limit";
import { duplicateTemplate, setTemplateArchived } from "@/modules/events/actions";
import { FieldsManager } from "@/modules/events/components/fields-manager";
import { MAX_TEMPLATES } from "@/modules/events/constants";
import { loadFields, loadTemplates } from "@/modules/events/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("events.settings");
  return { title: t("title") };
}

export default async function EventsSettingsPage({
  params,
}: PageProps<"/app/[orgSlug]/events/settings">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "events");
  requirePermission(ws, "events.manage");
  const [t, tt, te] = await Promise.all([
    getTranslations("events.settings"),
    getTranslations("events.settings.templates"),
    getTranslations("events"),
  ]);
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/events/settings`;
  // Fields and templates are business-wide: whoever runs events at any property.
  const cover = await departmentCover(ws);
  if (eventsWorkspace(ws, cover, null).limited)
    return (
      <EventsLimitPage title={t("title")} back={`/app/${slug}/events`} failed={cover.failed} />
    );
  const supabase = await createClient();
  const [{ fields, failed: fieldsFailed }, { templates, failed: templatesFailed }] =
    await Promise.all([
      loadFields(supabase, ws.organisation.id),
      loadTemplates(supabase, ws.organisation.id),
    ]);
  const active = templates.filter((x) => !x.archived_at);
  const archived = templates.filter((x) => x.archived_at);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={formatLongDate(new Date())}
        title={t("title")}
        description={t("description")}
      />
      <EventsTabs ws={ws} />
      {fieldsFailed || templatesFailed ? <Alert tone="danger">{te("loadError")}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("fields.title")}</CardTitle>
          <p className="text-muted-foreground text-sm">{t("fields.description")}</p>
        </CardHeader>
        <CardContent>
          <FieldsManager orgSlug={slug} fields={fields} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex flex-col gap-1">
            <CardTitle>{tt("title")}</CardTitle>
            <p className="text-muted-foreground text-sm">{tt("description")}</p>
          </div>
          {active.length < MAX_TEMPLATES ? (
            <Button asChild size="sm" className="h-11 self-start sm:h-9">
              <Link href={`${base}/templates/new`}>
                <Plus aria-hidden />
                {tt("new")}
              </Link>
            </Button>
          ) : null}
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {active.length === 0 ? (
            <EmptyState icon={FileText} title={tt("noneTitle")} body={tt("none")} />
          ) : (
            <ul className="divide-border border-border divide-y rounded-md border">
              {active.map((x) => (
                <li key={x.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <Link
                      href={`${base}/templates/${x.id}`}
                      className="text-primary font-semibold break-words hover:underline"
                    >
                      {x.name}
                    </Link>
                    <span className="text-muted-foreground text-sm">
                      {x.event_type ? te(`types.${x.event_type}`) : tt("anyType")}
                      {" · "}
                      {tt("lineCount", { count: x.lines.length })}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <ActionForm action={duplicateTemplate} hideSuccess>
                      <input type="hidden" name="orgSlug" value={slug} />
                      <input type="hidden" name="templateId" value={x.id} />
                      <SubmitButton
                        size="sm"
                        className="h-11 sm:h-9"
                        variant="secondary"
                        aria-label={tt("duplicateName", { name: x.name })}
                      >
                        {tt("duplicate")}
                      </SubmitButton>
                    </ActionForm>
                    <ActionForm action={setTemplateArchived} hideSuccess>
                      <input type="hidden" name="orgSlug" value={slug} />
                      <input type="hidden" name="templateId" value={x.id} />
                      <input type="hidden" name="archived" value="1" />
                      <SubmitButton
                        size="sm"
                        className="h-11 sm:h-9"
                        variant="ghost"
                        aria-label={tt("archiveName", { name: x.name })}
                      >
                        {tt("archive")}
                      </SubmitButton>
                    </ActionForm>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {archived.length ? (
            <details className="border-border rounded-md border">
              <summary className="cursor-pointer px-3 py-2 text-sm font-semibold">
                {tt("archivedTitle", { count: archived.length })}
              </summary>
              <ul className="divide-border divide-y">
                {archived.map((x) => (
                  <li key={x.id} className="flex items-center gap-3 px-3 py-2">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="font-medium break-words">{x.name}</span>
                      <span className="text-muted-foreground text-sm">
                        {tt("lineCount", { count: x.lines.length })}
                      </span>
                    </span>
                    <Badge>{tt("archived")}</Badge>
                    <ActionForm action={setTemplateArchived} hideSuccess>
                      <input type="hidden" name="orgSlug" value={slug} />
                      <input type="hidden" name="templateId" value={x.id} />
                      <input type="hidden" name="archived" value="0" />
                      <SubmitButton
                        size="sm"
                        className="h-11 sm:h-9"
                        variant="secondary"
                        aria-label={tt("restoreName", { name: x.name })}
                      >
                        {tt("restore")}
                      </SubmitButton>
                    </ActionForm>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
