import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople } from "@/core/people";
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
  const { data: template } = await supabase
    .from("au_templates")
    .select("*")
    .eq("id", templateId)
    .eq("organisation_id", ws.organisation.id)
    .maybeSingle();
  if (!template) notFound();

  const [{ data: versions }, { data: questions }, { properties }, people] = await Promise.all([
    supabase
      .from("au_template_versions")
      .select("id, version_no, pass_mark, created_by, created_at")
      .eq("template_id", template.id)
      .order("version_no", { ascending: false }),
    template.current_version_id
      ? supabase
          .from("au_questions")
          .select("section, label, guidance, weight, critical, photo_on_fail")
          .eq("version_id", template.current_version_id)
          .order("position")
      : Promise.resolve({ data: [] }),
    getCurrentProperty(ws),
    listPeople(ws),
  ]);
  const archived = !!template.archived_at;
  const canChange = canChangeAudit(ws, template.location_id, template.created_by);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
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
          <Card>
            <CardHeader>
              <CardTitle>{tAudits("template")}</CardTitle>
              <CardDescription>
                {t("passMarkShort", { mark: template.pass_mark })}
                {template.description ? ` · ${template.description}` : ""}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-6">
              {groupBySection(questions ?? []).map((g) => (
                <section key={g.section} className="flex flex-col gap-2">
                  <h3 className="font-semibold">{g.section}</h3>
                  <ol className="divide-border flex flex-col divide-y">
                    {g.items.map((q, n) => (
                      <li key={n} className="flex flex-col gap-1 py-2 text-sm">
                        <span className="flex flex-wrap items-center gap-2">
                          {q.label}
                          {q.critical ? <Badge tone="danger">{tAudits("critical")}</Badge> : null}
                        </span>
                        {q.guidance ? (
                          <span className="text-muted-foreground">{q.guidance}</span>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                </section>
              ))}
            </CardContent>
          </Card>
        </>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t("versionsTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col gap-2 text-sm">
            {(versions ?? []).map((v) => (
              <li key={v.id}>
                {t("versionLine", {
                  n: v.version_no,
                  mark: v.pass_mark,
                  name: displayName(people, v.created_by) || t("someone"),
                  time: formatDateTime(v.created_at),
                })}
                {v.id === template.current_version_id ? ` · ${t("current")}` : ""}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      {canChange ? (
        <Card>
          <CardHeader>
            <CardTitle>{archived ? t("restoreTitle") : t("archiveTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ActionForm action={setTemplateArchived}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="templateId" value={template.id} />
              <input type="hidden" name="archived" value={archived ? "0" : "1"} />
              <p className="text-muted-foreground text-sm">
                {archived ? t("restoreHint") : t("archiveHint")}
              </p>
              <SubmitButton variant="secondary" size="sm" className="self-start">
                {archived ? t("restore") : t("archive")}
              </SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
