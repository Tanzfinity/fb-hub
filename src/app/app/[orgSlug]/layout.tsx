import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell/app-shell";
import { NoticeProvider } from "@/components/forms/notices";
import { createClient } from "@/lib/supabase/server";
import { getWorkspace, listMyOrganisations } from "@/core/tenancy";
import { getCurrentProperty } from "@/core/properties";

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

  const supabase = await createClient();
  const [organisations, { current, properties }, { count: unreadCount }] = await Promise.all([
    listMyOrganisations(),
    getCurrentProperty(workspace),
    supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("organisation_id", workspace.organisation.id)
      .is("read_at", null),
  ]);

  return (
    <AppShell
      workspace={workspace}
      organisations={organisations}
      property={current}
      properties={properties}
      unreadCount={unreadCount ?? 0}
    >
      <NoticeProvider>{children}</NoticeProvider>
    </AppShell>
  );
}
