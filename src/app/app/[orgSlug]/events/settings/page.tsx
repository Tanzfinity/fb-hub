import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { TintBox } from "@/components/ui/tint-box";
import { ActionRow, OpenRow } from "@/components/ui/open-row";
import { ListRows } from "../../_hubs/list-rows";
import { PageHeader } from "@/components/app-shell/page-header";
import { EventsTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { departmentCover } from "@/core/department-kind";
import { can, getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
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
        title={t("title")}
        description={t("description")}
        actions={
          !templatesFailed && active.length < MAX_TEMPLATES ? (
            <Button asChild>
              <Link href={`${base}/templates/new`}>{tt("new")}</Link>
            </Button>
          ) : null
        }
      />
      <EventsTabs ws={ws} />
      {fieldsFailed || templatesFailed ? <Alert tone="danger">{te("loadError")}</Alert> : null}

      <ListRows tone="cream" title={t("property.title")} description={t("property.description")}>
        {(
          [
            "online",
            "prices",
            "contracts",
            ...(can(ws, "events.invoices") ? (["invoices"] as const) : []),
          ] as const
        ).map((key) => (
          <ActionRow key={key} title={t(`${key}.row`)} meta={t(`${key}.meta`)}>
            <Button asChild size="sm" variant="secondary">
              <Link href={`${base}/${key}`}>
                {t("property.open")}
                <span className="sr-only"> {t(`${key}.row`)}</span>
              </Link>
            </Button>
          </ActionRow>
        ))}
      </ListRows>

      {fieldsFailed ? null : (
        <TintBox
          heading="h2"
          tone="peach"
          title={t("fields.title")}
          count={fields.filter((x) => !x.archived_at).length}
          description={t("fields.description")}
        >
          <FieldsManager orgSlug={slug} fields={fields} />
        </TintBox>
      )}

      {templatesFailed ? null : (
        <ListRows
          tone="mauve"
          title={tt("title")}
          count={active.length}
          description={tt("description")}
        >
          {active.length ? null : <EmptyState title={tt("noneTitle")} body={tt("none")} />}
          {active.map((x) => (
            <ActionRow
              key={x.id}
              title={
                <Link
                  href={`${base}/templates/${x.id}`}
                  className="break-words underline-offset-4 hover:underline"
                >
                  {x.name}
                </Link>
              }
              meta={`${x.event_type ? te(`types.${x.event_type}`) : tt("anyType")} · ${tt("lineCount", { count: x.lines.length })}`}
            >
              <div className="flex flex-wrap items-center gap-1">
                <ActionForm action={duplicateTemplate} hideSuccess>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="templateId" value={x.id} />
                  <SubmitButton
                    size="sm"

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

                    variant="ghost"
                    aria-label={tt("archiveName", { name: x.name })}
                  >
                    {tt("archive")}
                  </SubmitButton>
                </ActionForm>
              </div>
            </ActionRow>
          ))}
          {archived.length ? (
            <OpenRow title={tt("archivedTitle", { count: archived.length })} flush>
              {archived.map((x) => (
                <ActionRow
                  key={x.id}
                  title={x.name}
                  meta={tt("lineCount", { count: x.lines.length })}
                  word={tt("archived")}
                >
                  <ActionForm action={setTemplateArchived} hideSuccess>
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="templateId" value={x.id} />
                    <input type="hidden" name="archived" value="0" />
                    <SubmitButton
                      size="sm"

                      variant="secondary"
                      aria-label={tt("restoreName", { name: x.name })}
                    >
                      {tt("restore")}
                    </SubmitButton>
                  </ActionForm>
                </ActionRow>
              ))}
            </OpenRow>
          ) : null}
        </ListRows>
      )}
    </div>
  );
}
