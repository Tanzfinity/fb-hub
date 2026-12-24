import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { can, getWorkspace } from "@/core/tenancy";
import { ImportForm } from "./import-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.people.import");
  return { title: t("title") };
}

export default async function PeopleImportPage({
  params,
}: PageProps<"/app/[orgSlug]/settings/people/import">) {
  const { orgSlug } = await params;
  const workspace = await getWorkspace(orgSlug);
  // The actions check people.manage again; hiding the page is not the control.
  if (!can(workspace, "people.manage")) notFound();
  const t = await getTranslations("settings.people.import");
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${workspace.organisation.slug}/settings/people`, label: t("back") }}
        title={t("title")}
        description={t("description")}
      />
      <TintBox heading="h2" title={t("file.label")} tone="peach">
        <BoxBody>
          <ImportForm orgSlug={workspace.organisation.slug} />
        </BoxBody>
      </TintBox>
    </div>
  );
}
