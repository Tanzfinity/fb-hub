import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AppShell } from "@/components/app-shell/app-shell";
import { NoticeProvider } from "@/components/forms/notices";
import { createClient } from "@/lib/supabase/server";
import { getWorkspace, listMyOrganisations } from "@/core/tenancy";

export async function generateMetadata({
  params,
}: LayoutProps<"/app/[orgSlug]">): Promise<Metadata> {
  const { orgSlug } = await params;
  const workspace = await getWorkspace(orgSlug);
  return { title: workspace.organisation.name, robots: { index: false, follow: false } };
}

export default async function WorkspaceLayout({ children, params }: LayoutProps<"/app/[orgSlug]">) {
  const { orgSlug } = await params;
  const workspace = await getWorkspace(orgSlug);
  const t = await getTranslations("app");

  const supabase = await createClient();
  const [organisations, { data: locations }, { count: unreadCount }] = await Promise.all([
    listMyOrganisations(),
    supabase
      .from("locations")
      .select("id, name")
      .eq("organisation_id", workspace.organisation.id)
      .is("archived_at", null)
      .order("name"),
    supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("organisation_id", workspace.organisation.id)
      .is("read_at", null),
  ]);

  const locationLabel =
    !locations || locations.length === 0
      ? t("noLocations")
      : locations.length === 1
        ? locations[0].name
        : t("allLocations");

  return (
    <AppShell
      workspace={workspace}
      organisations={organisations}
      locationLabel={locationLabel}
      unreadCount={unreadCount ?? 0}
    >
      <NoticeProvider>{children}</NoticeProvider>
    </AppShell>
  );
}
