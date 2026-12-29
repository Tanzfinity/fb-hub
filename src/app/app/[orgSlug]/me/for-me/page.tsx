import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { GrowingPanel } from "@/modules/staff/growing/components/growing-panel";
import { loadGrowing } from "@/modules/staff/growing/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.growing");
  return { title: t("forMe") };
}

/** The person's own goals, one-to-ones, figures and plan: everything their managers wrote, and their own words. */
export default async function ForMePage({ params }: PageProps<"/app/[orgSlug]/me/for-me">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "hr_pay");
  const t = await getTranslations("hr.growing");
  const slug = ws.organisation.slug;
  const growing = await loadGrowing(ws.membershipId);
  if (!growing) notFound();
  return (
    <div className="flex w-full flex-col gap-6">
      <PageHeader
        title={t("forMe")}
        description={growing.position ?? undefined}
        back={{ href: `/app/${slug}/me`, label: t("me") }}
      />
      <GrowingPanel slug={slug} person={ws.membershipId} growing={growing} />
    </div>
  );
}
