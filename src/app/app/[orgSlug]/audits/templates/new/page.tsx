import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert } from "@/components/ui/feedback";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { EXAMPLE_TEMPLATES, type ExampleKey } from "@/modules/audits/constants";
import { TemplateEditor, type TemplateDraft } from "@/modules/audits/components/template-editor";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("audits.templates");
  return { title: t("new") };
}

export default async function NewAuditTemplatePage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/audits/templates/new">) {
  const { orgSlug } = await params;
  const { example } = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "audits");
  if (!can(ws, "audits.manage")) notFound();
  const t = await getTranslations("audits.templates");
  const { properties } = await getCurrentProperty(ws);
  const key =
    typeof example === "string" && example in EXAMPLE_TEMPLATES ? (example as ExampleKey) : null;
  const ex = key ? EXAMPLE_TEMPLATES[key] : null;
  const canAll = can(ws, "locations.access_all");

  const initial: TemplateDraft = ex
    ? {
        templateId: null,
        seen: null,
        locationId: null,
        name: ex.name,
        description: ex.description,
        category: ex.category,
        passMark: ex.passMark,
        frequency: ex.frequency,
        questions: ex.questions,
      }
    : {
        templateId: null,
        seen: null,
        locationId: null,
        name: "",
        description: "",
        category: "brand_standards",
        passMark: 80,
        frequency: "monthly",
        questions: [
          {
            section: t("defaultSection"),
            label: "",
            guidance: null,
            weight: 1,
            critical: false,
            photo_on_fail: false,
          },
        ],
      };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${ws.organisation.slug}/audits/templates`, label: t("title") }}
        title={ex ? t("fromExample", { name: ex.name }) : t("new")}
        description={t("newIntro")}
      />
      {ex ? <Alert tone="info">{t("exampleNote")}</Alert> : null}
      {properties.length === 0 ? (
        <Alert tone="info">{t("noLocations")}</Alert>
      ) : (
        <TemplateEditor
          orgSlug={ws.organisation.slug}
          initial={initial}
          locations={properties.map((p) => ({ id: p.id, name: p.name }))}
          canAllProperties={canAll}
        />
      )}
    </div>
  );
}
