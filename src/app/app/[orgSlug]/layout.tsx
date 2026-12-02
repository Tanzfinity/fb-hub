import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell/app-shell";
import { NoticeProvider } from "@/components/forms/notices";
import { getWorkspace } from "@/core/tenancy";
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

  const { current, properties } = await getCurrentProperty(workspace);

  return (
    <AppShell
      workspace={workspace}
      organisations={workspace.organisations}
      property={current}
      properties={properties}
      unreadCount={workspace.unreadCount}
    >
      <NoticeProvider>{children}</NoticeProvider>
    </AppShell>
  );
}
