import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { uuidSchema } from "@/core/schemas";
import { formatDate } from "@/core/time";
import { getHrWorkspace } from "@/modules/hr/access";
import { GrowingPanel } from "@/modules/staff/growing/components/growing-panel";
import { loadGrowing } from "@/modules/staff/growing/data";
import { twoStepOk } from "@/core/two-step";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.growing.titles");
  return { title: t("goals") };
}

/** Goals and one-to-ones of somebody who left, for HR. People at work are opened from their own page. */
export default async function LeaverGoalsPage({
  params,
}: PageProps<"/app/[orgSlug]/staff/goals/person/[membershipId]">) {
  const { orgSlug, membershipId } = await params;
  const ws = await getHrWorkspace(orgSlug);
  if (!uuidSchema.safeParse(membershipId).success) notFound();
  const t = await getTranslations("hr.growing");
  const slug = ws.organisation.slug;
  const back = { href: `/app/${slug}/staff/goals`, label: t("titles.goals") };
  if (!twoStepOk(ws))
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("titles.goals")} back={back} />
        <MfaRequired next={`/app/${slug}/staff/goals/person/${membershipId}`} />
      </div>
    );
  const growing = await loadGrowing(membershipId);
  if (!growing?.left) notFound();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={growing.name}
        description={
          growing.ends_on ? t("leftOn", { date: formatDate(growing.ends_on) }) : undefined
        }
        back={back}
      />
      <GrowingPanel slug={slug} person={membershipId} growing={growing} />
    </div>
  );
}
