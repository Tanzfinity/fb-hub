import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import { londonToday } from "@/core/time";
import { GuestShell } from "@/core/visitor/guest-shell";
import { publicEnv } from "@/lib/env";
import { ApplyForm } from "@/modules/hr/hiring/components/apply-form";
import { publicJobPage } from "@/modules/hr/hiring/public-data";

export async function generateMetadata({ params }: PageProps<"/jobs/[slug]">): Promise<Metadata> {
  const [{ slug }, t] = await Promise.all([params, getTranslations("jobPage")]);
  const page = await publicJobPage(slug);
  return {
    title: { absolute: page ? t("title", { business: page.business }) : t("closedTitle") },
    robots: { index: false, follow: false },
  };
}

/** A business's open jobs, for a link on its website or in an advert. Off and unknown look the same. */
export default async function JobsPage({ params }: PageProps<"/jobs/[slug]">) {
  const [{ slug }, t] = await Promise.all([params, getTranslations("jobPage")]);
  const page = await publicJobPage(slug);
  if (!page) {
    return (
      <GuestShell title={t("closedTitle")} theme="light" accent={null}>
        <Alert live={false}>{t("closedBody")}</Alert>
      </GuestShell>
    );
  }
  return (
    <GuestShell title={t("title", { business: page.business })} theme="light" accent={null}>
      <ApplyForm
        slug={slug}
        page={page}
        today={londonToday()}
        fileUrl={`${publicEnv.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/applicant-file`}
      />
    </GuestShell>
  );
}
