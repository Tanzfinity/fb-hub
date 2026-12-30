import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { readBusinessColours } from "@/core/business-colours/choice";
import { can, getWorkspace } from "@/core/tenancy";
import { SettingsTop } from "../_parts/settings-top";
import { ColoursForm } from "./colours-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings");
  return { title: t("nav.colours") };
}

export default async function ColoursPage({
  params,
}: PageProps<"/app/[orgSlug]/settings/colours">) {
  const { orgSlug } = await params;
  const workspace = await getWorkspace(orgSlug);
  if (!can(workspace, "org.manage")) notFound();
  const t = await getTranslations("settings");
  const org = workspace.organisation;

  return (
    <div className="flex flex-col gap-6">
      <SettingsTop ws={workspace} title={t("nav.colours")} description={t("colours.description")} />
      <ColoursForm
        orgSlug={org.slug}
        saved={readBusinessColours(org.app_colours)}
        demo={org.is_demo && workspace.demoKind !== "own"}
      />
    </div>
  );
}
