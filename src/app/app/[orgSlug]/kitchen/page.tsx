import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { HubPage } from "../_hubs/hub-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("app.hubs.kitchen");
  return { title: t("title") };
}

/** The Kitchen hub: today's figures from existing pages, with links to each. */
export default async function KitchenPage({ params }: PageProps<"/app/[orgSlug]/kitchen">) {
  const { orgSlug } = await params;
  return <HubPage orgSlug={orgSlug} kind="kitchen" />;
}
