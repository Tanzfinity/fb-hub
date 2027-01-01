import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert } from "@/components/ui/feedback";
import { OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { displayName, listPeopleEver } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
import { canChangeAudit } from "@/modules/audits/access";
import { setTemplateArchived } from "@/modules/audits/actions";
import { groupBySection } from "@/modules/audits/constants";
import { TemplateEditor } from "@/modules/audits/components/template-editor";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("audits.templates");
  return { title: t("title") };
}

export default async function AuditTemplatePage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/audits/templates/[templateId]">) {
  const { orgSlug, templateId } = await params;
  const { saved } = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "audits");
  if (!can(ws, "audits.manage")) notFound();
  if (!uuidSchema.safeParse(templateId).success) notFound();
  const [t, tAudits] = await Promise.all([
    getTranslations("audits.templates"),
    getTranslations("audits"),
  ]);
  const slug = ws.organisation.slug;

  const supabase = await createClient();
  const { data: template } = await loaded(
    supabase
      .from("au_templates")
      .select("*")
      .eq("id", templateId)
      .eq("organisation_id", ws.organisation.id)
      .maybeSingle(),
  );
  if (!template) notFound();

  const [{ data: versions }, { data: questions }, { properties }, people] = await Promise.all([
    loaded(
      supabase
        .from("au_template_versions")
        .select("id, version_no, pass_mark, created_by, created_at")
        .eq("template_id", template.id)
        .order("version_no", { ascending: false }),
    ),
    loaded(
      template.current_version_id
        ? supabase
            .from("au_questions")
            .select("section, label, guidance, weight, critical, photo_on_fail")
            .eq("version_id", template.current_version_id)
            .order("position")
        : Promise.resolve({ data: [] }),
    ),
    getCurrentProperty(ws),
    listPeopleEver(ws),
  ]);
  const archived = !!template.archived_at;
  const canChange = canChangeAudit(ws, template.location_id, template.created_by);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${slug}/audits/templates`, label: t("title") }}
        title={template.name}
        description={canChange ? t("editIntro") : undefined}
      />
      {saved ? <Alert tone="success">{t("savedNotice")}</Alert> : null}
      {archived ? <Alert tone="info">{t("archivedNotice")}</Alert> : null}

      {canChange ? (
        <TemplateEditor
          orgSlug={slug}
          locations={properties.map((p) => ({ id: p.id, name: p.name }))}
          canAllProperties={can(ws, "locations.access_all")}
          initial={{
            templateId: template.id,
            seen: template.updated_at,
            locationId: template.location_id,
            name: template.name,
            description: template.description ?? "",
            category: template.category,
            passMark: template.pass_mark,
            frequency: template.frequency,
            questions: (questions ?? []).map((q) => ({ ...q })),
          }}
        />
      ) : (
        <>
          <Alert tone="info">
            {tAudits(template.location_id ? "notYours.template" : "notYours.templateAll")}
          </Alert>
          <TintBox
            heading="h2"
            tone="peach"
            title={tAudits("template")}
            count={t("passMarkShort", { mark: template.pass_mark })}
            description={template.description || undefined}
          >
            {groupBySection(questions ?? []).map((g) => (
              <section key={g.section} className="border-border border-t">
                <h3 className="px-5 pt-4 pb-1 font-bold">{g.section}</h3>
                <ol className="divide-border flex flex-col divide-y">
                  {g.items.map((q, n) => (
                    <li key={n} className="flex flex-col px-5 py-2.5">
                      <span>
                        {q.label}
                        {q.critical ? (
                          <span className="text-muted-foreground"> · {tAudits("critical")}</span>
                        ) : null}
                      </span>
                      {q.guidance ? (
                        <span className="text-muted-foreground text-sm">{q.guidance}</span>
                      ) : null}
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </TintBox>
        </>
      )}

      <TintBox heading="h2" tone="cream" title={t("versionsTitle")} count={versions?.length ?? 0}>
        <OpenRows>
          {(versions ?? []).map((v) => (
            <p key={v.id} className="px-5 py-2.5">
              {t("versionLine", {
                n: v.version_no,
                mark: v.pass_mark,
                name: displayName(people, v.created_by) || t("someone"),
                time: formatDateTime(v.created_at),
              })}
              {v.id === template.current_version_id ? ` · ${t("current")}` : ""}
            </p>
          ))}
          {canChange ? (
            <OpenRow title={archived ? t("restoreTitle") : t("archiveTitle")}>
              <ActionForm action={setTemplateArchived}>
                <input type="hidden" name="orgSlug" value={slug} />
                <input type="hidden" name="templateId" value={template.id} />
                <input type="hidden" name="archived" value={archived ? "0" : "1"} />
                <p className="text-muted-foreground text-sm">
                  {archived ? t("restoreHint") : t("archiveHint")}
                </p>
                <SubmitButton variant="secondary" className="self-start">
                  {archived ? t("restore") : t("archive")}
                </SubmitButton>
              </ActionForm>
            </OpenRow>
          ) : null}
        </OpenRows>
      </TintBox>
    </div>
  );
}
