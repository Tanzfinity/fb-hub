import { notFound } from "next/navigation";
import { canSeeSettings, getWorkspace } from "@/core/tenancy";

/** Who may open settings at all. Each page draws its own name and tabs (_parts/settings-top.tsx). */
export default async function SettingsLayout({
  children,
  params,
}: LayoutProps<"/app/[orgSlug]/settings">) {
  const { orgSlug } = await params;
  if (!canSeeSettings(await getWorkspace(orgSlug))) notFound();
  return children;
}
