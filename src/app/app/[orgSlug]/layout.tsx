import "@/app/raised.css";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell/app-shell";
import { NoticeProvider } from "@/components/forms/notices";
import { getWorkspace } from "@/core/tenancy";
import { getPropertyScope } from "@/core/properties";
import { hasAcceptedAcceptableUseIn } from "@/core/legal";
import { REQUESTED_PATH_HEADER, workspacePathOr } from "@/lib/requested-path";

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
    hasAcceptedAcceptableUseIn(workspace),
  ]);
  // First visit (or after the policy changes): accept the acceptable use policy once, then go on
  // to the page they asked for (only ever a page of this workspace).
  if (!accepted) {
    const asked = (await headers()).get(REQUESTED_PATH_HEADER);
    const next = workspacePathOr(asked, `/app/${orgSlug}`);
    redirect(`/account/terms?next=${encodeURIComponent(next)}`);
  }

  return (
    // The marker switches the signed-in app to the Sunrise look (globals.css, end).
    <div data-look="sunrise" className="flex min-h-full flex-1 flex-col">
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
    </div>
  );
}
