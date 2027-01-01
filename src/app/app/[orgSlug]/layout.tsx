import "@/app/raised.css";
import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AppShell } from "@/components/app-shell/app-shell";
import { PagePerson } from "@/components/forms/page-person";
import { NoticeProvider } from "@/components/forms/notices";
import { AccessHelpProvider } from "@/components/site/access-help";
import { accessHelp } from "@/core/access-help";
import { getWorkspace } from "@/core/tenancy";
import { readBusinessColours } from "@/core/business-colours/choice";
import { businessStyle } from "@/core/business-colours/style";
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

/** The browser's bar in the business's colours; without a choice, the app's own (root layout). */
export async function generateViewport({
  params,
}: LayoutProps<"/app/[orgSlug]">): Promise<Viewport> {
  const { orgSlug } = await params;
  const { organisation } = await getWorkspace(orgSlug);
  const style = businessStyle(readBusinessColours(organisation.app_colours));
  if (!style) return {};
  return {
    themeColor: [
      { media: "(prefers-color-scheme: light)", color: style.bar.light },
      { media: "(prefers-color-scheme: dark)", color: style.bar.dark },
    ],
  };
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

  // For the pages that say "no": only the names of modules this person could switch on.
  const help = accessHelp(workspace);
  const names = await getTranslations("moduleNames");
  const moduleNames = Object.fromEntries(
    Object.keys(help.off ?? {}).map((m) => [m, names(m as "stock")]),
  );

  // The business's own colours, from the row that is already here: no extra call, and in the page
  // itself, so nothing flashes. Only values our own function worked out, never stored text.
  const colours = businessStyle(readBusinessColours(workspace.organisation.app_colours));
  return (
    // The marker switches the signed-in app to the Sunrise look (globals.css, end).
    <div
      data-look="sunrise"
      {...(colours ? { "data-colours": "" } : {})}
      className="flex min-h-full flex-1 flex-col"
    >
      <PagePerson id={workspace.user.id} />
      {colours ? <style dangerouslySetInnerHTML={{ __html: colours.css }} /> : null}
      <AppShell
        workspace={workspace}
        organisations={workspace.organisations}
        property={current}
        properties={properties}
        scopeAll={mode === "all"}
        unreadCount={workspace.unreadCount}
      >
        <NoticeProvider>
          <AccessHelpProvider help={help} moduleNames={moduleNames}>
            {children}
          </AccessHelpProvider>
        </NoticeProvider>
      </AppShell>
    </div>
  );
}
