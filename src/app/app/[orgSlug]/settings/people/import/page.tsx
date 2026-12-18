import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import Link from "@/components/ui/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
      <Link
        href={`/app/${workspace.organisation.slug}/settings/people`}
        className="text-primary inline-flex items-center gap-1 self-start text-sm font-semibold hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t("back")}
      </Link>
      <Card>
        <CardHeader>
          <CardTitle>{t("title")}</CardTitle>
          <CardDescription>{t("description")}</CardDescription>
        </CardHeader>
        <CardContent>
          <ImportForm orgSlug={workspace.organisation.slug} />
        </CardContent>
      </Card>
    </div>
  );
}
