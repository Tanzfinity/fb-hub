import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell/app-shell";
import { NoticeProvider } from "@/components/forms/notices";
import { getWorkspace } from "@/core/tenancy";
import { getPropertyScope } from "@/core/properties";
import { hasAcceptedAcceptableUse } from "@/core/legal";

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

  const [{ current, properties, mode }, accepted] = await Promise.all([
    getPropertyScope(workspace),
    hasAcceptedAcceptableUse(workspace.user.id, workspace.user.isAnonymous),
  ]);
  // First visit (or after the policy changes): accept the acceptable use policy once.
  if (!accepted) redirect(`/account/terms?next=${encodeURIComponent(`/app/${orgSlug}`)}`);

  return (
    <AppShell
      workspace={workspace}
      organisations={workspace.organisations}
      property={current}
      properties={properties}
      scopeAll={mode === "all"}
      unreadCount={workspace.unreadCount}
    >
      <NoticeProvider>{children}</NoticeProvider>
    </AppShell>
  );
}
